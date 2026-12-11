/*
 * autonomy-calc.js — autonomía de NEO a partir de las corrientes medidas.
 *
 * Constantes medidas (docs/metrics/consumo_20261024_preliminar/informe.md,
 * INA219 en la salida de 5 V): corriente media por estado y duración media
 * de cada tramo de una interacción completa.
 *
 *   E_día(5 V) = Σ (V × I_estado × t_estado) / 3600   [Wh]
 *   E_bat      = celdas × capacidad_Ah × 3,7 V
 *   Días       = E_bat × η_boost / E_día
 *
 * η = 0,85 es un supuesto explícito del propio experimento: la medida
 * definitiva (INA219 del lado de la batería) todavía no se hizo.
 */
(function () {
  'use strict';

  var el = document.getElementById('autonomy');
  if (!el) return;

  var V = 5.0;                       // rail medido (media 5.009)

  // Estados medidos: mA medios y segundos por interacción
  var STATES = {
    rest:   { ma: 118.9, label: 'listening for the wake word' },
    wake:   { ma: 137.4, label: 'wake word + inference', t: 3.88 },
    listen: { ma: 131.0, label: 'recording the question', t: 8.22 },
    send:   { ma: 153.1, label: 'sending audio over Wi-Fi', t: 1.37 },
    wait:   { ma: 135.1, label: 'waiting for the answer', t: 7.53 }
  };
  var SPEAK_MA = 301.7;              // hablando (depende de la respuesta)
  var SPEAK_DEFAULT = 2.24;          // media medida (26.81 s / 12)

  var ETA = 0.85;                    // supuesta, ver cabecera
  var CELL_V = 3.7;

  var days = el.querySelector('.js-ac-days');
  var sub = el.querySelector('.js-ac-sub');
  var bar = el.querySelector('.js-ac-bar');
  var legend = el.querySelector('.js-ac-legend');
  var insight = el.querySelector('.js-ac-insight');
  var stats = el.querySelector('.js-ac-stats');
  var inN = el.querySelector('.js-ac-n');
  var inSpeak = el.querySelector('.js-ac-speak');
  var inCap = el.querySelector('.js-ac-cap');
  var outN = el.querySelector('.js-ac-n-val');
  var outSpeak = el.querySelector('.js-ac-speak-val');
  var outCap = el.querySelector('.js-ac-cap-val');

  var SEGMENTS = [
    { key: 'rest', color: '#3a4250', label: 'listening' },
    { key: 'wake', color: '#00e5ff', label: 'wake word' },
    { key: 'listen', color: '#00b8d4', label: 'recording' },
    { key: 'send', color: '#ffb86c', label: 'network' },
    { key: 'wait', color: '#8a93a3', label: 'waiting' },
    { key: 'speak', color: '#ff2a6d', label: 'speaking' }
  ];

  function buildLegend() {
    legend.innerHTML = '';
    SEGMENTS.forEach(function (s) {
      var li = document.createElement('li');
      li.innerHTML = '<i style="background:' + s.color + '"></i><span>' + s.label +
        '</span><b>–</b>';
      legend.appendChild(li);
      s.el = li.querySelector('b');
      s.li = li;
    });
  }

  function compute(n, speak, capAh) {
    var active = n * (STATES.wake.t + STATES.listen.t + STATES.send.t + STATES.wait.t + speak);
    if (active > 86400) active = 86400;
    var rest = Math.max(0, 86400 - active);

    var wh = {};
    wh.rest = V * (STATES.rest.ma / 1000) * rest / 3600;
    wh.wake = V * (STATES.wake.ma / 1000) * (n * STATES.wake.t) / 3600;
    wh.listen = V * (STATES.listen.ma / 1000) * (n * STATES.listen.t) / 3600;
    wh.send = V * (STATES.send.ma / 1000) * (n * STATES.send.t) / 3600;
    wh.wait = V * (STATES.wait.ma / 1000) * (n * STATES.wait.t) / 3600;
    wh.speak = V * (SPEAK_MA / 1000) * (n * speak) / 3600;

    var total = 0;
    for (var k in wh) total += wh[k];

    var battery = 3 * capAh * CELL_V;      // 3 celdas en paralelo
    var usable = battery * ETA;
    return {
      wh: wh, total: total, battery: battery,
      days: usable / total,
      restPct: wh.rest / total * 100
    };
  }

  function render() {
    var n = +inN.value, speak = +inSpeak.value, cap = +inCap.value;
    outN.textContent = n + ' / day';
    outSpeak.textContent = speak.toFixed(1) + ' s';
    outCap.textContent = (3 * cap).toFixed(1) + ' Ah pack';

    var r = compute(n, speak, cap);
    var d = r.days;
    days.textContent = d >= 10 ? d.toFixed(0) : d.toFixed(1);
    sub.textContent = d >= 1
      ? '≈ ' + (d * 24).toFixed(0) + ' h on a ' + r.battery.toFixed(1) + ' Wh pack'
      : '≈ ' + (d * 24).toFixed(1) + ' h — under a day';

    bar.innerHTML = '';
    SEGMENTS.forEach(function (s) {
      var pct = (r.wh[s.key] / r.total) * 100;
      var span = document.createElement('span');
      span.style.background = s.color;
      span.style.width = pct.toFixed(2) + '%';
      // un mínimo visible para que un 0,2 % no desaparezca
      span.style.minWidth = (pct > 0 && pct < 1) ? '3px' : '0';
      span.title = s.label + ': ' + (r.wh[s.key] * 1000).toFixed(0) + ' mWh/day';
      bar.appendChild(span);
      s.el.textContent = (r.wh[s.key] * 1000).toFixed(0) + ' mWh';
      s.li.classList.toggle('is-zero', r.wh[s.key] * 1000 < 0.5);
    });

    var perInteraction = n > 0 ? (r.total - r.wh.rest) / n * 1000 : 0;
    var toDouble = perInteraction > 0 ? (r.wh.rest / (perInteraction / 1000)) : Infinity;
    insight.textContent = 'listening is ' + r.restPct.toFixed(1) + ' % of the budget: ' +
      (r.total * 1000).toFixed(0) + ' mWh a day' +
      (n > 0 ? ', and one interaction costs ' + perInteraction.toFixed(1) + ' mWh' : '') +
      (isFinite(toDouble)
        ? '. You would need about ' + Math.round(toDouble / 10) * 10 + ' interactions a day to double the drain'
        : '') +
      '. To last a week, idle current has to fall from 118.9 mA to ' +
      (118.9 * (r.days / 7)).toFixed(0) + ' mA.';

    stats.textContent = r.battery.toFixed(1) + ' Wh pack × ' + ETA.toFixed(2) +
      ' boost efficiency = ' + (r.battery * ETA).toFixed(1) + ' Wh usable · ' +
      'at rest NEO draws ' + (V * STATES.rest.ma / 1000).toFixed(2) + ' W';
  }

  buildLegend();
  [inN, inSpeak, inCap].forEach(function (i) { i.addEventListener('input', render); });
  render();
})();
