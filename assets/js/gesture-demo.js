/*
 * gesture-demo.js — UI de la demo "inference in your browser".
 *
 * Reproduce ventanas reales del test set (100 muestras a 100 Hz), las dibuja
 * como un osciloscopio de 6 ejes, corre gesture-model.js y muestra las 5
 * probabilidades. Sin dependencias.
 */
(function () {
  'use strict';

  var el = document.getElementById('gesture-demo');
  if (!el) return;

  var STATUS = el.querySelector('.js-status-text');
  var DOT = el.querySelector('.js-status');
  var GLYPH = el.querySelector('.js-glyph');
  var CLS = el.querySelector('.js-class');
  var CONF = el.querySelector('.js-conf');
  var TRUTH = el.querySelector('.js-truth');
  var PROBS = el.querySelector('.js-probs');
  var COUNT = el.querySelector('.js-count');
  var STATS = el.querySelector('.js-stats');
  var PLOT = el.querySelector('.js-plot');
  var TOGGLE = el.querySelector('.js-toggle');
  var PREV = el.querySelector('.js-prev');
  var NEXT = el.querySelector('.js-next');
  var NOTE = el.querySelector('.js-note');
  var READOUT = el.querySelector('.demo-readout');

  var ENGLISH = { arriba: 'up', abajo: 'down', izquierda: 'left', derecha: 'right', reposo: 'rest' };
  var GLYPHS = { up: '\u2191', down: '\u2193', left: '\u2190', right: '\u2192', rest: '\u00b7' };
  var AXIS_COLORS = ['#00e5ff', '#ff2a6d', '#c7d0dd', '#ffb86c', '#a8e6a1', '#b18cff'];
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MONO = (getComputedStyle(document.documentElement).getPropertyValue('--mono') || 'monospace').trim();
  var current = new Float32Array(600);

  var model = null;
  var replay = null;
  var windows = null;          // Float32Array con todas las ventanas
  var meta = null;
  var range = null;            // escalas fijas de los dos paneles
  var rows = [];               // filas de la lista de probabilidades
  var state = { i: -1, playing: false, phase: 'idle', progress: 0, seen: 0, hits: 0, lat: [], token: 0, timer: 0 };

  // ── carga ────────────────────────────────────────────────────────────────
  function fail(msg) {
    DOT.classList.add('is-error');
    STATUS.textContent = msg;
  }

  function load() {
    STATUS.textContent = 'loading 430 KB model…';
    Promise.all([
      fetch(el.dataset.model).then(function (r) { return r.json(); }),
      fetch(el.dataset.weights).then(function (r) { return r.arrayBuffer(); }),
      fetch(el.dataset.replay).then(function (r) { return r.json(); }),
      fetch(el.dataset.windows).then(function (r) { return r.arrayBuffer(); })
    ]).then(function (res) {
      meta = res[0];
      replay = res[2];
      windows = new Float32Array(res[3]);
      model = window.GestureModel.build(meta, res[1]);
      init();
    }).catch(function (err) {
      console.error(err);
      fail('model unavailable — check the console');
    });
  }

  function init() {
    DOT.classList.remove('is-loading', 'is-error');
    STATUS.textContent = (meta.weightsBytes / 1024).toFixed(0) + ' KB float32 · ' +
      (meta.params / 1000).toFixed(0) + ' k params · ' + replay.count + ' windows';
    if (NOTE) {
      NOTE.textContent = 'The same graph the ESP32-S3 runs: ' + (meta.params / 1000).toFixed(0) +
        ' k parameters, ' + (meta.weightsBytes / 1024).toFixed(0) + ' KB of float32 weights ' +
        '(the .tflite it came from is 437 KB). No ML runtime — a 120-line forward pass in plain ' +
        'JS, weights fetched once.';
    }
    range = computeRange();
    buildBars();
    resize();
    render(-1);
    model.predict(windowAt(0));   // calienta el JIT: la primera medida real no lo paga
    showWindow(0);
    TOGGLE.disabled = false;
  }

  // ── datos ────────────────────────────────────────────────────────────────
  function windowAt(i) {
    var T = meta.input.window, C = meta.input.axes;
    return windows.subarray(i * T * C, (i + 1) * T * C);
  }

  function computeRange() {
    var T = meta.input.window, C = meta.input.axes;
    var accel = [], gyro = [];
    for (var i = 0; i < replay.count; i++) {
      var w = windowAt(i);
      for (var t = 0; t < T; t++) {
        for (var c = 0; c < 6; c++) (c < 3 ? accel : gyro).push(w[t * C + c]);
      }
    }
    function percentile(arr, p) {
      var s = arr.slice().sort(function (a, b) { return a - b; });
      return s[Math.floor(p * (s.length - 1))];
    }
    function robust(arr, minSpan) {
      var lo = percentile(arr, 0.02), hi = percentile(arr, 0.98);
      if (hi - lo < minSpan) {
        var mid = (hi + lo) / 2;
        lo = mid - minSpan / 2;
        hi = mid + minSpan / 2;
      }
      var pad = (hi - lo) * 0.12;
      return [lo - pad, hi + pad];
    }
    return { accel: robust(accel, 1.0), gyro: robust(gyro, 60) };
  }

  // ── barras de probabilidad ───────────────────────────────────────────────
  function buildBars() {
    PROBS.innerHTML = '';
    meta.displayOrder.forEach(function (idx) {
      var name = ENGLISH[meta.labels[idx]] || meta.labels[idx];
      var li = document.createElement('li');
      li.className = 'demo-row';
      li.dataset.idx = idx;
      li.innerHTML = '<span class="demo-row-label">' + name + '</span>' +
        '<span class="demo-row-track"><i></i></span>' +
        '<span class="demo-row-val">–</span>';
      PROBS.appendChild(li);
      rows.push({
        li: li,
        fill: li.querySelector('i'),
        val: li.querySelector('.demo-row-val'),
        idx: idx,
        name: name
      });
    });
  }

  // ── reloj / osciloscopio ─────────────────────────────────────────────────
  var ctx = PLOT.getContext('2d');
  var dpr = 1, W = 0, H = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = PLOT.getBoundingClientRect();
    W = Math.max(280, Math.round(rect.width));
    H = W < 480 ? 176 : 202;
    PLOT.width = Math.round(W * dpr);
    PLOT.height = Math.round(H * dpr);
    PLOT.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render(state.i);
  }

  var PAD_R = 6;

  function axisFmt(v, span) { return v.toFixed(span < 20 ? 1 : 0); }

  function panel(label, top, height, valueRange, progress, chan, padL) {
    var T = meta.input.window, C = meta.input.axes;
    var w = W - padL - PAD_R;
    var lo = valueRange[0], hi = valueRange[1];
    var span = hi - lo;
    function y(v) { return top + height - ((v - lo) / span) * height; }

    ctx.save();
    // marco
    ctx.strokeStyle = 'rgba(255,255,255,.07)';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL + .5, top + .5, w, height);
    // rejilla vertical cada 0.2 s
    ctx.strokeStyle = 'rgba(255,255,255,.05)';
    for (var g = 1; g < 5; g++) {
      var gx = padL + (w * g) / 5;
      ctx.beginPath();
      ctx.moveTo(gx + .5, top);
      ctx.lineTo(gx + .5, top + height);
      ctx.stroke();
    }
    // cero
    if (lo < 0 && hi > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,.12)';
      ctx.beginPath();
      ctx.moveTo(padL, Math.round(y(0)) + .5);
      ctx.lineTo(padL + w, Math.round(y(0)) + .5);
      ctx.stroke();
    }
    // etiquetas del eje
    ctx.fillStyle = 'rgba(122,128,140,.9)';
    ctx.font = '10px ' + MONO;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(axisFmt(hi, span), padL - 7, y(hi));
    ctx.fillText(axisFmt(lo, span), padL - 7, y(lo));

    // rótulo del panel: se dibuja al final para quedar por encima de las trazas
    var lw = ctx.measureText(label).width;

    // trazas hasta el progreso
    var upto = Math.max(1, Math.round(progress * T));
    for (var c = 0; c < 3; c++) {
      ctx.strokeStyle = AXIS_COLORS[chan + c];
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (var t = 0; t < upto; t++) {
        var v = current[t * C + chan + c];
        var px = padL + (w * t) / (T - 1);
        var py = y(v);
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // playhead
    if (progress > 0 && progress < 1) {
      var hx = padL + (w * (upto - 1)) / (T - 1);
      ctx.strokeStyle = 'rgba(0,229,255,.45)';
      ctx.beginPath();
      ctx.moveTo(hx + .5, top);
      ctx.lineTo(hx + .5, top + height);
      ctx.stroke();
    }
    // rótulo, encima de las trazas
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(12,14,18,.88)';
    ctx.fillRect(padL + 3, top + 3, lw + 10, 14);
    ctx.fillStyle = 'rgba(122,128,140,.85)';
    ctx.fillText(label, padL + 8, top + 5);

    ctx.restore();
    return padL;
  }
  function render(i) {
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    if (i < 0 || !range) {
      ctx.fillStyle = 'rgba(122,128,140,.55)';
      ctx.font = '12px ' + MONO;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('waiting for the first window…', W / 2, H / 2);
      return;
    }

    // ancho de las etiquetas del eje, medido con la fuente definitiva
    var spanA = range.accel[1] - range.accel[0];
    var spanG = range.gyro[1] - range.gyro[0];
    ctx.font = '10px ' + MONO;
    var padL = 20 + Math.max(
      ctx.measureText(axisFmt(range.accel[1], spanA)).width,
      ctx.measureText(axisFmt(range.accel[0], spanA)).width,
      ctx.measureText(axisFmt(range.gyro[1], spanG)).width,
      ctx.measureText(axisFmt(range.gyro[0], spanG)).width
    );
    padL = Math.round(padL);

    var topH = Math.round((H - 18) * 0.56), gap = 22;
    var botH = H - 18 - topH - gap;
    panel('accel · g', 4, topH - 4, range.accel, state.progress, 0, padL);
    panel('gyro · °/s', topH + gap, botH, range.gyro, state.progress, 3, padL);

    // eje temporal
    ctx.fillStyle = 'rgba(122,128,140,.55)';
    ctx.font = '10px ' + MONO;
    ctx.textBaseline = 'top';
    var w = W - padL - PAD_R;
    for (var k = 0; k <= 5; k++) {
      var txt = (k / 5).toFixed(1) + (k === 5 ? ' s' : '');
      var lx = padL + (w * k) / 5;
      ctx.textAlign = k === 0 ? 'left' : (k === 5 ? 'right' : 'center');
      ctx.fillText(txt, k === 0 ? lx - 5 : lx, H - 13);
    }
  }

  // ── reproducción ─────────────────────────────────────────────────────────
  function setReadout(pred, conf, truth) {
    var key = ENGLISH[meta.labels[pred]];
    READOUT.classList.remove('is-waiting');
    GLYPH.textContent = GLYPHS[key] || '·';
    CLS.textContent = key.toUpperCase();
    CONF.textContent = (conf * 100).toFixed(1) + '%';
    var ok = meta.labels[pred] === truth;
    TRUTH.textContent = ok ? '✓ match' : '✗ miss · actual ' + (ENGLISH[truth] || truth);
    TRUTH.className = 'demo-truth js-truth ' + (ok ? 'is-ok' : 'is-miss');
  }

  function updateBars(probs, pred) {
    rows.forEach(function (row) {
      var p = probs[row.idx];
      row.fill.style.width = (p * 100).toFixed(1) + '%';
      row.val.textContent = p.toFixed(3);
      row.li.classList.toggle('is-max', row.idx === pred);
    });
  }

  function showWindow(i) {
    if (!replay) return;
    state.token++;
    if (state.timer) { clearTimeout(state.timer); state.timer = 0; }
    var token = state.token;
    i = ((i % replay.count) + replay.count) % replay.count;
    state.i = i;
    state.phase = 'streaming';
    state.progress = 0;
    current.set(windowAt(i));
    READOUT.classList.add('is-waiting');
    COUNT.textContent = (i + 1) + ' / ' + replay.count;
    TRUTH.textContent = '';
    TRUTH.className = 'demo-truth js-truth';
    rows.forEach(function (r) { r.li.classList.remove('is-max'); });

    if (REDUCED) { state.progress = 1; render(i); infer(token); return; }

    var start = performance.now();
    var dur = 850;
    (function frame(now) {
      if (token !== state.token) return;
      var p = Math.min(1, (now - start) / dur);
      state.progress = p;
      render(i);
      if (p < 1) requestAnimationFrame(frame);
      else infer(token);
    })(start);
  }

  function infer(token) {
    state.phase = 'inferring';
    var t0 = performance.now();
    var probs = model.predict(windowAt(state.i)).slice();
    var t1 = performance.now();

    if (token !== state.token) return;
    var lat = t1 - t0;
    state.lat.push(lat);
    state.seen++;
    var pred = model.argmax(probs);
    var truth = replay.windows[state.i].label;
    if (meta.labels[pred] === truth) state.hits++;

    updateBars(probs, pred);
    setReadout(pred, probs[pred], truth);
    updateStats();
    state.phase = 'done';
    if (state.playing) state.timer = setTimeout(function () {
      state.timer = 0;
      if (state.playing && state.i < replay.count - 1) showWindow(state.i + 1);
      else if (state.playing) { state.playing = false; syncToggle(); }
    }, 850);
  }

  function updateStats() {
    var sorted = state.lat.slice().sort(function (a, b) { return a - b; });
    var med = sorted[Math.floor(sorted.length / 2)] || 0;
    STATS.textContent = 'replayed ' + state.seen + ' / ' + replay.count +
      ' · matched ' + state.hits + ' · ' + med.toFixed(2) + ' ms per window (median)';
    STATS.title = 'measured in this browser tab; the first call includes JIT warm-up';
  }

  function syncToggle() {
    TOGGLE.textContent = state.playing ? '❚❚ pause' : '▶ replay';
    TOGGLE.setAttribute('aria-pressed', String(state.playing));
  }

  TOGGLE.disabled = true;
  syncToggle();

  TOGGLE.addEventListener('click', function () {
    if (!replay) return;
    state.playing = !state.playing;
    syncToggle();
    if (state.playing && (state.phase === 'done' || state.phase === 'idle')) {
      showWindow(state.i + 1 > replay.count - 1 ? 0 : state.i + 1);
    }
  });

  PREV.addEventListener('click', function () {
    if (!replay) return;
    state.playing = false;
    syncToggle();
    showWindow(state.i - 1);
  });

  NEXT.addEventListener('click', function () {
    if (!replay) return;
    state.playing = false;
    syncToggle();
    showWindow(state.i + 1);
  });

  document.addEventListener('keydown', function (e) {
    if (!el.contains(document.activeElement) && document.activeElement !== document.body) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); NEXT.click(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); PREV.click(); }
  });

  var ro = window.ResizeObserver ? new ResizeObserver(function () { if (range) resize(); }) : null;
  if (ro) ro.observe(PLOT);
  window.addEventListener('resize', function () { if (range) resize(); });

  // Carga diferida: el modelo se pide cuando la demo entra en pantalla.
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          io.disconnect();
          load();
        }
      });
    }, { rootMargin: '200px' });
    io.observe(el);
  } else {
    load();
  }
})();
