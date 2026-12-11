/*
 * wakeword-demo.js — UI de "Hola NEO, frame by frame".
 *
 * Tres modos en la misma página:
 *   1. replay de clips reales del dataset, con el MFCC llenándose a 100 fps
 *      mientras suena el audio;
 *   2. grabar 1.5 s con el micrófono y clasificar esa toma;
 *   3. nada sale del navegador: el audio nunca se sube.
 */
(function () {
  'use strict';

  var el = document.getElementById('wakeword-demo');
  if (!el) return;

  var STATUS = el.querySelector('.js-ww-status');
  var STATUS_TXT = el.querySelector('.js-ww-status-text');
  var SCORE = el.querySelector('.js-ww-score');
  var CLS = el.querySelector('.js-ww-class');
  var NOTE = el.querySelector('.js-ww-note');
  var GAUGE = el.querySelector('.js-ww-gauge');
  var PROBS = el.querySelector('.js-ww-probs');
  var COUNT = el.querySelector('.js-ww-count');
  var STATS = el.querySelector('.js-ww-stats');
  var PLAY = el.querySelector('.js-ww-play');
  var REC = el.querySelector('.js-ww-rec');
  var WAVE = el.querySelector('.js-ww-wave');
  var MFCC = el.querySelector('.js-ww-mfcc');
  var CLIPS = el.querySelector('.js-ww-clips');

  var LABELS = ['hola_neo', 'desconocido', 'silencio'];
  var NICE = { hola_neo: 'hola neo', desconocido: 'other words', silencio: 'silence' };
  var N_FRAMES = 148, N_COEF = 40, N_SAMPLES = 24000;

  var model = null, mfcc = null, ref = null, ctx = null;
  var clips = [];        // {file,label,scores,features,pcm,buffer}
  var rec = null;        // última grabación (misma forma que un clip)
  var current = -1;
  var playing = false;
  var raf = 0;

  // ── carga ────────────────────────────────────────────────────────────────
  function fail(msg) {
    STATUS.classList.add('is-error');
    STATUS_TXT.textContent = msg;
  }

  function load() {
    Promise.all([
      fetch(el.dataset.model).then(function (r) { return r.json(); }),
      fetch(el.dataset.weights).then(function (r) { return r.arrayBuffer(); }),
      fetch(el.dataset.filterbank).then(function (r) { return r.arrayBuffer(); }),
      fetch(el.dataset.reference).then(function (r) { return r.json(); })
    ]).then(function (res) {
      var meta = res[0];
      ref = res[3];
      mfcc = window.WakewordMfcc.build(res[2]);
      model = window.WakewordModel.build(meta, res[1]);
      init(meta);
    }).catch(function (err) {
      console.error(err);
      fail('model unavailable — check the console');
    });
  }

  function init(meta) {
    STATUS.classList.remove('is-loading', 'is-error');
    STATUS_TXT.textContent = (meta.weightsBytes / 1024).toFixed(0) + ' KB · ' +
      (meta.params / 1000).toFixed(1) + 'k params · ' + meta.input.frames + '×' + meta.input.coeffs + ' MFCC';

    buildBars();
    buildClipButtons();
    resize();
    drawEmpty();
    PLAY.disabled = true;
    REC.disabled = false;

    clips = ref.clips.map(function (c) { return { file: c.file, label: c.label, scores: c.scores, ready: false }; });
    selectClip(0);
  }

  // ── barras de clase ──────────────────────────────────────────────────────
  function buildBars() {
    PROBS.innerHTML = '';
    LABELS.forEach(function (name, i) {
      var li = document.createElement('li');
      li.className = 'ww-row';
      li.innerHTML = '<span class="ww-row-label">' + NICE[name] + '</span>' +
        '<span class="ww-row-track"><i></i></span><span class="ww-row-val">–</span>';
      PROBS.appendChild(li);
      li._fill = li.querySelector('i');
      li._val = li.querySelector('.ww-row-val');
      li._index = i;
    });
  }

  function buildClipButtons() {
    CLIPS.innerHTML = '';
    ref.clips.forEach(function (c, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ww-clip';
      b.textContent = c.file.replace('.wav', '');
      b.addEventListener('click', function () { selectClip(i, true); });
      CLIPS.appendChild(b);
    });
  }

  // ── clip: cargar, extraer, dibujar ───────────────────────────────────────
  function selectClip(i, autoplay) {
    if (i < 0 || i >= clips.length) return;
    current = i;
    stopPlayback();
    [].forEach.call(CLIPS.children, function (b, k) { b.classList.toggle('is-active', k === i); });

    var clip = clips[i];
    COUNT.textContent = clip.file.replace('.wav', '');
    resetScore();

    if (clip.ready) {
      afterClip(clip, autoplay);
      return;
    }
    PLAY.disabled = true;
    fetch(el.dataset.clips + clip.file)
      .then(function (r) { return r.arrayBuffer(); })
      .then(function (buf) {
        var parsed = window.WakewordMfcc.parseWav(buf);
        clip.pcm = parsed.pcm;
        var t0 = performance.now();
        clip.features = mfcc.extract(parsed.pcm);
        var t1 = performance.now();
        clip.scores = Array.from(model.predict(clip.features));
        var t2 = performance.now();
        clip.ms = [t1 - t0, t2 - t1];
        clip.ranges = featureRanges(clip.features);
        clip.ready = true;
        STATS.textContent = 'mfcc ' + clip.ms[0].toFixed(1) + ' ms + inference ' +
          clip.ms[1].toFixed(1) + ' ms · threshold 0.7618';
        afterClip(clip, autoplay);
      })
      .catch(function (e) { console.error(e); fail('clip failed'); });
  }

  function afterClip(clip, autoplay) {
    drawWave(clip.pcm, 1);
    clearMfcc();
    PLAY.disabled = false;
    if (autoplay) play();
  }

  // ── reproducción con revelado del MFCC ───────────────────────────────────
  function stopPlayback() {
    playing = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (ctx && ctx._src) { try { ctx._src.stop(); } catch (e) { } ctx._src = null; }
    PLAY.textContent = '▶ play';
  }

  function play() {
    var clip = (current >= 0) ? clips[current] : rec;
    if (!clip || !clip.pcm) return;
    stopPlayback();
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();

    var buffer = ctx.createBuffer(1, clip.pcm.length, 16000);
    var ch = buffer.getChannelData(0);
    for (var i = 0; i < clip.pcm.length; i++) ch[i] = clip.pcm[i] / 32768;

    var src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    ctx._src = src;
    playing = true;
    PLAY.textContent = '■ stop';
    resetScore();

    var t0 = ctx.currentTime + 0.03;
    src.start(t0);
    var dur = clip.pcm.length / 16000;

    function tick() {
      if (!playing) return;
      var t = ctx.currentTime - t0;
      var p = Math.max(0, Math.min(1, t / dur));
      drawWave(clip.pcm, p);
      drawMfcc(clip.features, Math.round(p * N_FRAMES), clip.ranges);
      if (p < 1) raf = requestAnimationFrame(tick);
      else finish(clip);
    }
    raf = requestAnimationFrame(tick);
  }

  function finish(clip) {
    playing = false;
    PLAY.textContent = '▶ play';
    drawMfcc(clip.features, N_FRAMES, clip.ranges);
    showScores(clip.scores, clip.label);
  }

  // ── grabación ────────────────────────────────────────────────────────────
  function record() {
    if (!mfcc) return;
    stopPlayback();
    current = -1;
    rec = null;
    [].forEach.call(CLIPS.children, function (b) { b.classList.remove('is-active'); });
    PLAY.disabled = true;
    resetScore();
    clearMfcc();
    REC.disabled = true;
    REC.textContent = '● recording…';

    navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    }).then(function (stream) {
      var ctxRec = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      var src = ctxRec.createMediaStreamSource(stream);
      var proc = ctxRec.createScriptProcessor(4096, 1, 1);
      var pcm = new Int16Array(N_SAMPLES);
      var n = 0;

      proc.onaudioprocess = function (e) {
        var input = e.inputBuffer.getChannelData(0);
        for (var i = 0; i < input.length && n < N_SAMPLES; i++, n++) {
          var v = Math.max(-1, Math.min(1, input[i]));
          pcm[n] = v < 0 ? v * 32768 : v * 32767;
        }
        drawRecording(pcm, n);
        COUNT.textContent = 'recording ' + (n / 16000).toFixed(1) + ' s';
        if (n >= N_SAMPLES) stop();
      };

      function stop() {
        proc.onaudioprocess = null;
        try { src.disconnect(); proc.disconnect(); } catch (e) { }
        stream.getTracks().forEach(function (t) { t.stop(); });
        ctxRec.close();
        REC.disabled = false;
        REC.textContent = '● record 1.5 s';
        if (n < N_SAMPLES * 0.5) {
          NOTE.textContent = 'too short — hold for 1.5 s';
          return;
        }
        for (var k = n; k < N_SAMPLES; k++) pcm[k] = 0;

        var features = mfcc.extract(pcm);
        var scores = Array.from(model.predict(features));
        rec = { pcm: pcm, features: features, ranges: featureRanges(features), scores: scores };
        drawWave(pcm, 1);
        drawMfcc(features, N_FRAMES, rec.ranges);
        showScores(scores, null);
        PLAY.disabled = false;
        COUNT.textContent = 'your voice';
        STATS.textContent = 'recorded ' + (n / 16000).toFixed(2) + ' s · ' +
          'mfcc + inference in this tab, nothing uploaded';
      }

      src.connect(proc);
      proc.connect(ctxRec.destination);   // necesario para que el nodo corra
    }).catch(function (e) {
      console.error(e);
      REC.disabled = false;
      REC.textContent = '● record 1.5 s';
      NOTE.textContent = (e && e.name === 'NotAllowedError')
        ? 'microphone blocked — allow it in the browser'
        : 'no microphone available';
    });
  }

  // ── pintura ──────────────────────────────────────────────────────────────
  var ctxWave = WAVE.getContext('2d');
  var ctxMfcc = MFCC.getContext('2d');
  var dpr = 1, W = 0, H = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(280, Math.round(el.getBoundingClientRect().width - 40));
    var hWave = W < 480 ? 54 : 64;
    var hMfcc = W < 480 ? 110 : 140;
    [[WAVE, ctxWave, hWave], [MFCC, ctxMfcc, hMfcc]].forEach(function (p) {
      p[0].width = Math.round(W * dpr);
      p[0].height = Math.round(p[2] * dpr);
      p[0].style.height = p[2] + 'px';
      p[1].setTransform(dpr, 0, 0, dpr, 0, 0);
    });
  }

  function drawEmpty() {
    ctxWave.fillStyle = 'rgba(122,128,140,.5)';
    ctxWave.font = '11px ui-monospace, monospace';
    ctxWave.textAlign = 'center';
    ctxWave.fillText('no audio yet', W / 2, 24);
  }

  function drawWave(pcm, progress) {
    var h = WAVE.height / dpr;
    var mid = h / 2;
    var upto = Math.floor(pcm.length * progress);
    var step = pcm.length / W;
    ctxWave.clearRect(0, 0, W, h);

    // pico global para escalar grabaciones flojas
    var peak = 0.02;
    for (var s = 0; s < upto; s += 7) {
      var a = Math.abs(pcm[s] / 32768);
      if (a > peak) peak = a;
    }
    var gain = Math.min(1, 0.95 / peak);

    // rejilla central
    ctxWave.strokeStyle = 'rgba(255,255,255,.06)';
    ctxWave.beginPath();
    ctxWave.moveTo(0, mid + 0.5);
    ctxWave.lineTo(W, mid + 0.5);
    ctxWave.stroke();

    // envolvente min/max por columna: un sample por píxel se aliasearía
    ctxWave.strokeStyle = 'rgba(0,229,255,.75)';
    ctxWave.lineWidth = 1;
    ctxWave.beginPath();
    for (var x = 0; x < W; x++) {
      var i0 = Math.floor(x * step), i1 = Math.min(upto, Math.floor((x + 1) * step));
      if (i0 >= upto) break;
      var lo = 1, hi = -1;
      for (var i = i0; i < i1; i++) {
        var v = pcm[i] / 32768;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi < lo) { lo = hi = 0; }
      ctxWave.moveTo(x + 0.5, mid - hi * gain * (mid - 2));
      ctxWave.lineTo(x + 0.5, mid - lo * gain * (mid - 2) + 0.5);
    }
    ctxWave.stroke();
  }

  function drawRecording(pcm, n) {
    ctxWave.clearRect(0, 0, W, WAVE.height / dpr);
    var h = WAVE.height / dpr, mid = h / 2;
    var maxX = Math.floor((n / N_SAMPLES) * W);
    ctxWave.strokeStyle = 'rgba(255,42,109,.75)';
    ctxWave.beginPath();
    for (var x = 0; x < maxX; x++) {
      var i = Math.floor((x / W) * N_SAMPLES);
      var v = pcm[i] / 32768;
      var y = mid - v * (mid - 2);
      if (x === 0) ctxWave.moveTo(x, y); else ctxWave.lineTo(x, y);
    }
    ctxWave.stroke();
  }

  function clearMfcc() {
    ctxMfcc.clearRect(0, 0, W, MFCC.height / dpr);
    ctxMfcc.fillStyle = 'rgba(255,255,255,.02)';
    ctxMfcc.fillRect(0, 0, W, MFCC.height / dpr);
  }

  /** Rango por coeficiente (p5..p95): cada banda usa todo el color. */
  function featureRanges(features) {
    var ranges = new Array(N_COEF);
    var buf = new Float64Array(N_FRAMES);
    for (var c = 0; c < N_COEF; c++) {
      for (var f = 0; f < N_FRAMES; f++) buf[f] = features[f * N_COEF + c];
      var s = Array.prototype.slice.call(buf).sort(function (a, b) { return a - b; });
      ranges[c] = [s[Math.floor(N_FRAMES * 0.05)], s[Math.floor(N_FRAMES * 0.95)]];
    }
    return ranges;
  }

  /** Dibuja los primeros `frames` cuadros del MFCC (40 filas × 148 columnas). */
  function drawMfcc(features, frames, ranges) {
    var h = MFCC.height / dpr;
    ctxMfcc.clearRect(0, 0, W, h);
    if (!features) return;
    var cw = W / N_FRAMES, chh = h / N_COEF;

    for (var c = 0; c < N_COEF; c++) {
      var lo = ranges ? ranges[c][0] : -40;
      var span = Math.max(1e-3, (ranges ? ranges[c][1] : 40) - lo);
      for (var f = 0; f < frames; f++) {
        var t = (features[f * N_COEF + c] - lo) / span;
        ctxMfcc.fillStyle = colour(t < 0 ? 0 : t > 1 ? 1 : t);
        ctxMfcc.fillRect(f * cw, c * chh, cw + 0.6, chh + 0.6);
      }
    }

    ctxMfcc.strokeStyle = 'rgba(255,255,255,.1)';
    ctxMfcc.strokeRect(0.5, 0.5, W - 1, h - 1);
    // marcas cada 25 cuadros (0.25 s)
    ctxMfcc.strokeStyle = 'rgba(255,255,255,.12)';
    for (var k = 25; k < N_FRAMES; k += 25) {
      var x = Math.round(k * cw) + 0.5;
      ctxMfcc.beginPath();
      ctxMfcc.moveTo(x, 0);
      ctxMfcc.lineTo(x, h);
      ctxMfcc.stroke();
    }
  }

  /** Rampa perceptual: fondo → azul → cian → ámbar. */
  function colour(t) {
    var stops = [
      [8, 10, 16], [10, 60, 96], [0, 190, 220], [160, 240, 255], [255, 200, 120]
    ];
    var p = t * (stops.length - 1);
    var i = Math.min(stops.length - 2, Math.floor(p));
    var k = p - i;
    var a = stops[i], b = stops[i + 1];
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * k) + ',' +
      Math.round(a[1] + (b[1] - a[1]) * k) + ',' +
      Math.round(a[2] + (b[2] - a[2]) * k) + ')';
  }

  // ── resultado ────────────────────────────────────────────────────────────
  function resetScore() {
    SCORE.textContent = '—';
    CLS.textContent = 'waiting';
    CLS.className = 'ww-class js-ww-class';
    NOTE.textContent = 'pick a clip or record 1.5 s';
    GAUGE.style.width = '0%';
    [].forEach.call(PROBS.children, function (li) {
      li._fill.style.width = '0%';
      li._val.textContent = '–';
      li.classList.remove('is-max');
    });
  }

  function showScores(scores, truth) {
    var best = 0;
    for (var i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;

    SCORE.textContent = scores[0].toFixed(3);
    CLS.textContent = NICE[LABELS[best]];
    var hit = best === 0;
    CLS.className = 'ww-class js-ww-class ' + (hit ? 'is-hit' : 'is-miss');
    GAUGE.style.width = Math.min(100, scores[0] * 100) + '%';

    if (truth) {
      NOTE.textContent = (LABELS[best] === truth)
        ? 'correct · truth: ' + NICE[truth]
        : 'miss · truth: ' + NICE[truth];
    } else {
      NOTE.textContent = hit
        ? 'detected — this is a voice the model was trained on'
        : 'not a wake word' + (scores[0] > 0.4 ? ' — close, this is the borderline' : '');
    }

    [].forEach.call(PROBS.children, function (li) {
      var p = scores[li._index];
      li._fill.style.width = (p * 100).toFixed(1) + '%';
      li._val.textContent = p.toFixed(3);
      li.classList.toggle('is-max', li._index === best);
    });
  }

  // ── eventos ──────────────────────────────────────────────────────────────
  PLAY.addEventListener('click', function () {
    if (playing) stopPlayback();
    else play();
  });
  REC.addEventListener('click', record);

  var ro = window.ResizeObserver ? new ResizeObserver(function () {
    if (!mfcc) return;
    resize();
    var clip = current >= 0 ? clips[current] : rec;
    if (clip && clip.pcm) { drawWave(clip.pcm, 1); drawMfcc(clip.features, N_FRAMES, clip.ranges); }
  }) : null;
  if (ro) ro.observe(el);

  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { io.disconnect(); load(); }
      });
    }, { rootMargin: '200px' });
    io.observe(el);
  } else {
    load();
  }
})();
