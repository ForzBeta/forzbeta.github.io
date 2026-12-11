/*
 * loadpilot-sim.js — un día simulado con el motor de reglas real.
 *
 * El motor (loadpilot-rules.js) es el C++ portado y verificado. Lo que se
 * modela aquí, y por eso va declarado, es el mundo que lo rodea:
 *
 *   - FV: campana de 7:00 a 19:00, pico `pvPeak` a las 13:00.
 *   - Casa: 250 W de base + la potencia nominal de cada relé encendido.
 *   - Batería: capacidad en Wh, SOC por integración de (FV − carga),
 *     con 0.92 de eficiencia al cargar y la tensión derivada del SOC.
 *   - Red: presente salvo en la ventana de corte.
 *   - Protección de batería (Safety.h): con SOC < 20 % se apagan los relés
 *     no esenciales; con SOC < 12 % también los esenciales.
 *
 * Nada de esto pretende ser eléctricamente exacto: es el escenario mínimo
 * para que las reglas del firmware tengan algo que decidir.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadPilotSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DT_S = 5;                 // paso de simulación
  var DAY_S = 86400;
  var SAMPLE_S = 60;            // resolución de la traza

  // Cargas nominales del escenario (W)
  var LOADS = {
    freezer: { nominalW: 150, base: 0 },
    pump: { nominalW: 600, base: 0 },
    ac: { nominalW: 1200, base: 0 },
    lights: { nominalW: 200, base: 0 },
    emergency: { nominalW: 60, base: 0 }
  };
  var HOUSE_BASE_W = 250;

  function pvAt(t, peak) {
    var h = t / 3600;
    if (h < 7 || h > 19) return 0;
    return peak * Math.sin(Math.PI * (h - 7) / 12);
  }

  function socToVolts(soc) {
    return 23.0 + (Math.max(0, Math.min(100, soc)) / 100) * 4.2;   // 23.0 – 27.2 V
  }

  function actionOn(action, startedAtS, nowS) {
    if (!action) return false;
    if (action.type === 'on') return true;
    if (action.type === 'off') return false;
    var elapsed = Math.max(0, nowS - startedAtS);
    if (action.type === 'cycle') {
      var period = (action.onS + action.offS) || 1;
      return (elapsed % period) < action.onS;
    }
    if (action.type === 'onfor') return elapsed < action.onS;
    return false;
  }

  /**
   * @param {object} opts {relays, engines, capacityWh, pvPeakW, outageStartMin, outageEndMin}
   * @returns {{samples: Array, stats: object}}
   */
  function run(opts) {
    var relays = opts.relays;
    var engines = opts.engines;
    var capacityWh = opts.capacityWh || 5000;
    var pvPeak = opts.pvPeakW || 3000;
    var outageFrom = opts.outageStartMin == null ? -1 : opts.outageStartMin;
    var outageTo = opts.outageEndMin == null ? -1 : opts.outageEndMin;

    var soc = opts.startSoc == null ? 62 : opts.startSoc;
    var relayOn = relays.map(function () { return false; });
    var actionStart = relays.map(function () { return 0; });
    var lastAction = relays.map(function () { return null; });
    var samples = [];
    var nextSample = 0;
    var depletedAt = null;
    var gridMinutes = 0, relayMinutes = relays.map(function () { return 0; });

    for (var t = 0; t < DAY_S; t += DT_S) {
      var minute = Math.floor(t / 60);
      var inOutage = outageFrom >= 0 && minute >= outageFrom && minute < outageTo;
      var grid = !inOutage;
      var pv = pvAt(t, pvPeak);

      var load = HOUSE_BASE_W;
      for (var i = 0; i < relays.length; i++) {
        if (relayOn[i]) load += LOADS[relays[i].kind].nominalW;
      }

      var batteryA = grid ? Math.max(0, (pv - load) / socToVolts(soc))
                          : (pv - load) / socToVolts(soc);

      var state = {
        socPct: soc,
        minuteOfDay: minute,
        inv: {
          pvPowerW: pv,
          loadPowerW: load,
          batteryVoltageV: socToVolts(soc),
          batteryCurrentA: batteryA,
          gridVoltageV: grid ? 120 : 0,
          gridFlag: grid ? 1 : 0,
          alarms: 0
        }
      };

      var rulesNow = [];
      for (var r = 0; r < relays.length; r++) {
        var d = engines[r].evaluate(state, relayOn[r], t * 1000);
        var key = d.action.type + ':' + d.action.onS + ':' + d.action.offS;
        if (lastAction[r] !== key) { lastAction[r] = key; actionStart[r] = t; }
        relayOn[r] = actionOn(d.action, actionStart[r], t);
        rulesNow.push(d.rule);

        // Protección de batería: por encima de las reglas, como Safety.h
        if (!relays[r].essential && soc < 20) relayOn[r] = false;
        if (soc < 12) relayOn[r] = false;
      }

      if (grid) gridMinutes += DT_S / 60;
      for (var k = 0; k < relays.length; k++) if (relayOn[k]) relayMinutes[k] += DT_S / 60;

      // Balance de energía. Con red, el déficit lo cubre la red: la batería
      // sólo carga con excedente. Sin red, todo sale (o entra) de la batería.
      var net = grid ? Math.max(0, pv - load) : (pv - load);
      var eff = net > 0 ? 0.92 : 1.0;
      soc += (net * eff * DT_S) / (capacityWh * 3600) * 100;
      if (soc < 5) { soc = 5; if (depletedAt === null) depletedAt = minute; }
      if (soc > 100) soc = 100;

      if (t >= nextSample) {
        samples.push({
          t: minute,
          soc: Math.round(soc * 10) / 10,
          pv: Math.round(pv),
          load: Math.round(load),
          grid: grid,
          on: relayOn.slice(),
          rules: rulesNow.slice()
        });
        nextSample += SAMPLE_S;
      }
    }

    return {
      samples: samples,
      stats: {
        gridHours: Math.round(gridMinutes / 60 * 10) / 10,
        depletedAt: depletedAt,
        onHours: relayMinutes.map(function (m) { return Math.round(m / 60 * 10) / 10; }),
        finalSoc: Math.round(soc * 10) / 10,
        capacityWh: capacityWh
      }
    };
  }

  return { run: run, LOADS: LOADS, HOUSE_BASE_W: HOUSE_BASE_W, DT_S: DT_S };
});
