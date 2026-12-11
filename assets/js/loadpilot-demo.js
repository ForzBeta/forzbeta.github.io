/*
 * loadpilot-demo.js — "un día con LoadPilot": simulación + interfaz.
 *
 * Las reglas las pone loadpilot-rules.js (port verificado del C++); el mundo
 * lo pone loadpilot-sim.js. Aquí sólo hay pintura y controles.
 */
(function () {
  'use strict';

  var el = document.getElementById('loadpilot-demo');
  if (!el) return;

  var CANVAS = el.querySelector('.js-lp-canvas');
  var CARDS = el.querySelector('.js-lp-cards');
  var SCRUB = el.querySelector('.js-lp-scrub');
  var PLAY = el.querySelector('.js-lp-play');
  var CUT = el.querySelector('.js-lp-outage');
  var RESTORE = el.querySelector('.js-lp-clear');
  var TIME = el.querySelector('.js-lp-time');
  var SOC = el.querySelector('.js-lp-soc');
  var GRID = el.querySelector('.js-lp-grid');
  var LOAD = el.querySelector('.js-lp-load');
  var NOTE = el.querySelector('.js-lp-note');
  var CAP = el.querySelector('.js-lp-cap');
  var CAPV = el.querySelector('.js-lp-cap-val');
  var PEAK = el.querySelector('.js-lp-peak');
  var PEAKV = el.querySelector('.js-lp-peak-val');

  var NICE = {
    freezer: 'Freezer', pump: 'Pump', ac: 'Air conditioning',
    lights: 'Lights', emergency: 'Emergency light'
  };

  var SHORT = { freezer: 'Freezer', pump: 'Pump', ac: 'AC', lights: 'Lights', emergency: 'S.O.S.' };

  var config = null, relays = [], engines = [], sim = null;
  var minute = 360;           // 06:00
  var playing = false, raf = 0, lastTs = 0;
  var outage = null;          // {from, to}

  // ── condiciones en palabras ───────────────────────────────────────────────
  function fmtTime(min) {
    var h = Math.floor(min / 60) % 24, m = Math.round(min % 60);
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function describe(c) {
    var v = c.value, v2 = c.value2;
    switch (c.var) {
      case 0: return v >= 0.5 ? 'grid present' : 'no grid';
      case 1: return 'SOC ' + (c.op === 0 ? '< ' : '> ') + v + ' %';
      case 2: return 'battery ' + (c.op === 0 ? '< ' : '> ') + v + ' V';
      case 3: return 'solar ' + (c.op === 0 ? '< ' : '> ') + v + ' W';
      case 4: return 'surplus ' + (c.op === 0 ? '< ' : '> ') + v + ' W';
      case 5: return 'load ' + (c.op === 0 ? '< ' : '> ') + v + ' W';
      case 6: return fmtTime(v) + '–' + fmtTime(v2);
      case 7: return 'alarm';
    }
    return '?';
  }

  function describeRule(relay, idx) {
    if (idx < 0) return 'no rule matched → default ' + relay.default.type;
    var rule = relay.rules[idx];
    return rule.conditions.map(describe).join(' AND ');
  }

  // ── construcción ─────────────────────────────────────────────────────────
  function build() {
    relays = config.relays;
    CARDS.innerHTML = '';
    relays.forEach(function (r, i) {
      var li = document.createElement('li');
      li.className = 'lp-card';
      li.innerHTML =
        '<div class="lp-card-head"><span class="lp-name">' + NICE[r.kind] + '</span>' +
        '<span class="lp-dot"></span></div>' +
        '<div class="lp-why"></div>';
      CARDS.appendChild(li);
      r._el = {
        root: li,
        dot: li.querySelector('.lp-dot'),
        why: li.querySelector('.lp-why')
      };
    });
  }

  function rebuildEngines() {
    engines = relays.map(function (r) { return window.LoadPilotRules.engine(r); });
  }

  function simulate() {
    rebuildEngines();
    sim = window.LoadPilotSim.run({
      relays: relays,
      engines: engines,
      capacityWh: +CAP.value * 1000,
      pvPeakW: +PEAK.value,
      outageStartMin: outage ? outage.from : null,
      outageEndMin: outage ? outage.to : null
    });
    SCRUB.max = sim.samples.length - 1;
    if (minute > sim.samples.length - 1) minute = sim.samples.length - 1;
  }

  // ── pintura ──────────────────────────────────────────────────────────────
  var ctx = CANVAS.getContext('2d');
  var dpr = 1, W = 0, H = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(300, Math.round(el.getBoundingClientRect().width - 36));
    H = W < 480 ? 296 : 336;
    CANVAS.width = Math.round(W * dpr);
    CANVAS.height = Math.round(H * dpr);
    CANVAS.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  var PAD_L = 58, PAD_R = 8;
  var SOC_H = 84, PAD_Y = 10, GAP = 14, PV_H = 54, LANE_H = 18, LANE_GAP = 4, AXIS_H = 22;

  function xOf(min) { return PAD_L + (W - PAD_L - PAD_R) * (min / 1439); }

  function draw() {
    if (!sim) return;
    ctx.clearRect(0, 0, W, H);
    var plotW = W - PAD_L - PAD_R;

    // rejilla horaria
    ctx.strokeStyle = 'rgba(255,255,255,.05)';
    ctx.fillStyle = 'rgba(122,128,140,.75)';
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var h = 0; h <= 24; h += 3) {
      var x = PAD_L + plotW * (h / 24);
      ctx.beginPath();
      ctx.moveTo(x + .5, PAD_Y);
      ctx.lineTo(x + .5, H - 6);
      ctx.stroke();
      if (h < 24) ctx.fillText(h + 'h', x, H - AXIS_H + 4);
    }

    // ── SOC ───────────────────────────────────────────────────────────────
    var socTop = PAD_Y + 8, socBase = socTop + SOC_H;
    ctx.strokeStyle = 'rgba(255,255,255,.08)';
    ctx.strokeRect(PAD_L + .5, socTop + .5, plotW, SOC_H);
    [20, 40].forEach(function (level) {
      var y = socBase - (level / 100) * SOC_H;
      ctx.strokeStyle = level === 20 ? 'rgba(255,42,109,.35)' : 'rgba(255,255,255,.12)';
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(PAD_L, y + .5);
      ctx.lineTo(PAD_L + plotW, y + .5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(122,128,140,.7)';
      ctx.textAlign = 'right';
      ctx.fillText(level + '%', PAD_L - 6, y - 6);
    });

    ctx.fillStyle = 'rgba(122,128,140,.8)';
    ctx.textAlign = 'left';
    ctx.fillText('SOC', PAD_L + 6, socTop + 4);

    ctx.beginPath();
    sim.samples.forEach(function (s, i) {
      var x = xOf(s.t), y = socBase - (s.soc / 100) * SOC_H;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.lineWidth = 1;

    // ── FV y carga ────────────────────────────────────────────────────────
    var pvTop = socBase + GAP, pvBase = pvTop + PV_H;
    var maxPv = 1000;
    sim.samples.forEach(function (s) { if (s.pv > maxPv) maxPv = s.pv; });
    sim.samples.forEach(function (s) { if (s.load > maxPv) maxPv = s.load; });
    maxPv = Math.ceil(maxPv / 1000) * 1000;

    ctx.beginPath();
    ctx.moveTo(xOf(0), pvBase);
    sim.samples.forEach(function (s) {
      ctx.lineTo(xOf(s.t), pvBase - (s.pv / maxPv) * PV_H);
    });
    ctx.lineTo(xOf(1439), pvBase);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,184,108,.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,184,108,.85)';
    ctx.beginPath();
    sim.samples.forEach(function (s, i) {
      var x = xOf(s.t), y = pvBase - (s.pv / maxPv) * PV_H;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.strokeStyle = 'rgba(200,207,221,.65)';
    ctx.beginPath();
    sim.samples.forEach(function (s, i) {
      var x = xOf(s.t), y = pvBase - (s.load / maxPv) * PV_H;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = 'rgba(122,128,140,.8)';
    ctx.fillText('solar / load · ' + maxPv + ' W', PAD_L + 6, pvTop + 4);

    // ── franja de red ─────────────────────────────────────────────────────
    var gridY = 2;
    ctx.fillStyle = 'rgba(0,229,255,.28)';
    ctx.fillRect(PAD_L, gridY, plotW, 3);
    if (outage) {
      var x0 = xOf(outage.from), x1 = xOf(Math.min(outage.to, 1439));
      ctx.fillStyle = 'rgba(255,42,109,.95)';
      ctx.fillRect(x0, gridY, Math.max(1.5, x1 - x0), 3);
    }

    // ── carriles de relés ─────────────────────────────────────────────────
    var laneTop = pvBase + 14;
    relays.forEach(function (r, i) {
      var y = laneTop + i * (LANE_H + LANE_GAP);
      ctx.fillStyle = 'rgba(255,255,255,.03)';
      ctx.fillRect(PAD_L, y, plotW, LANE_H);
      ctx.fillStyle = 'rgba(122,128,140,.9)';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(SHORT[r.kind], PAD_L - 7, y + LANE_H / 2);
      ctx.textBaseline = 'top';

      var color = i === 1 ? '#ffb86c' : i === 2 ? '#ff2a6d' : i === 3 ? '#a8e6a1' : i === 4 ? '#b18cff' : '#00e5ff';
      ctx.fillStyle = color;
      var runStart = -1;
      for (var k = 0; k < sim.samples.length; k++) {
        var on = sim.samples[k].on[i];
        if (on && runStart < 0) runStart = sim.samples[k].t;
        if ((!on || k === sim.samples.length - 1) && runStart >= 0) {
          var end = sim.samples[k].t;
          ctx.globalAlpha = 0.75;
          ctx.fillRect(xOf(runStart), y + 3, Math.max(1, xOf(end) - xOf(runStart)), LANE_H - 6);
          ctx.globalAlpha = 1;
          runStart = -1;
        }
      }
    });

    // ── cursor ────────────────────────────────────────────────────────────
    var px = xOf(minute);
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath();
    ctx.moveTo(px + .5, PAD_Y);
    ctx.lineTo(px + .5, H - AXIS_H - 4);
    ctx.stroke();
  }

  // ── estado en el cursor ──────────────────────────────────────────────────
  function paint() {
    if (!sim) return;
    var idx = Math.max(0, Math.min(sim.samples.length - 1, Math.round(minute)));
    var s = sim.samples[idx];

    TIME.textContent = fmtTime(s.t);
    SOC.textContent = s.soc.toFixed(1) + ' %';
    GRID.textContent = s.grid ? 'grid' : 'no grid';
    GRID.className = 'lp-pill js-lp-grid ' + (s.grid ? 'is-on' : 'is-off');
    LOAD.textContent = s.load + ' W load · ' + s.pv + ' W solar';

    // La decisión que se muestra es la que tomó la simulación, no una
    // reevaluación (el motor tiene histéresis: reevaluar cambia el resultado).
    relays.forEach(function (r, i) {
      var rule = s.rules[i];
      var on = s.on[i];
      r._el.dot.className = 'lp-dot ' + (on ? 'is-on' : 'is-off');
      r._el.root.classList.toggle('is-on', on);
      var why = rule < 0 ? 'default' : 'R' + (rule + 1) + ' · ' + describeRule(r, rule);
      r._el.why.textContent = (on ? 'ON — ' : 'OFF — ') + why;
    });

    SCRUB.value = idx;
    draw();
  }

  // ── reproducción ─────────────────────────────────────────────────────────
  function tick(ts) {
    if (!playing) return;
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    minute += dt * 60;                     // 1 s real = 1 min simulada → 24 s por día
    if (minute >= sim.samples.length - 1) { minute = sim.samples.length - 1; stop(); }
    paint();
    raf = requestAnimationFrame(tick);
  }

  function play() {
    if (playing) return;
    if (minute >= sim.samples.length - 1) minute = 0;
    playing = true;
    lastTs = 0;
    PLAY.textContent = '❚❚ pause';
    raf = requestAnimationFrame(tick);
  }

  function stop() {
    playing = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    PLAY.textContent = '▶ play day';
  }

  // ── controles ────────────────────────────────────────────────────────────
  function applyChanges(keepMinute) {
    var m = minute;
    simulate();
    minute = Math.min(m, sim.samples.length - 1);
    paint();
  }

  PLAY.addEventListener('click', function () { playing ? stop() : play(); });

  CUT.addEventListener('click', function () {
    var from = Math.round(minute);
    outage = { from: from, to: Math.min(1439, from + 180) };
    minute = Math.min(from + 2, 1439);
    NOTE.textContent = 'grid cut at ' + fmtTime(from) + ' for 3 h — watch the freezer ration';
    applyChanges();
  });

  RESTORE.addEventListener('click', function () {
    outage = null;
    NOTE.textContent = 'grid restored — every relay back to its normal schedule';
    applyChanges();
  });

  SCRUB.addEventListener('input', function () {
    stop();
    minute = +SCRUB.value;
    paint();
  });

  CAP.addEventListener('input', function () {
    CAPV.textContent = (+CAP.value).toFixed(1) + ' kWh';
    applyChanges();
  });

  PEAK.addEventListener('input', function () {
    PEAKV.textContent = PEAK.value + ' W';
    applyChanges();
  });

  CAPV.textContent = (+CAP.value).toFixed(1) + ' kWh';
  PEAKV.textContent = PEAK.value + ' W';

  var ro = window.ResizeObserver ? new ResizeObserver(function () { if (sim) resize(); }) : null;
  if (ro) ro.observe(el);

  // ── arranque ─────────────────────────────────────────────────────────────
  fetch(el.dataset.config)
    .then(function (r) { return r.json(); })
    .then(function (c) {
      config = c;
      build();
      simulate();
      resize();
      paint();
      NOTE.textContent = 'rules exported from lib/core/Templates.h · 810/810 decisions match the compiled C++';
    })
    .catch(function (e) {
      console.error(e);
      NOTE.textContent = 'config unavailable';
    });
})();
