/*
 * loadpilot-rules.js — motor de reglas de LoadPilot, portado a JS.
 *
 * Es una traducción línea a línea de lib/core/Rules.cpp (mismo orden de
 * evaluación, misma histéresis, mismas esperas, misma semántica de
 * "la primera regla cuyas condiciones se cumplen manda"). No se reinterpreta
 * nada: si el C++ cambia, este archivo hay que volver a portarlo y el test
 * tools/test_loadpilot_rules.mjs lo detecta contra las 810 decisiones que
 * genera el propio C++ compilado.
 *
 * Config: assets/loadpilot/config.json, exportado desde Templates.h.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadPilotRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VAR = { Grid: 0, Soc: 1, BatteryV: 2, PvW: 3, PvSurplusW: 4, LoadW: 5, TimeOfDay: 6, Alarm: 7 };
  var OP = { Lt: 0, Gt: 1, Is: 2, InWindow: 3 };
  var SHORT_HOLD_S = 300;

  var ACTION = ['off', 'on', 'cycle', 'onfor'];
  var ACTION_TYPE = { off: 0, on: 1, cycle: 2, onfor: 3 };

  /** SystemState::gridPresent() — tensión > 80 V o el bit del inversor sin descarga. */
  function gridPresent(inv) {
    var byVoltage = !isNaN(inv.gridVoltageV) && inv.gridVoltageV > 80;
    var byFlag = inv.gridFlag === 1 && !(inv.batteryCurrentA < -1);
    return byVoltage || byFlag;
  }

  function valueOf(v, s, cfg, relayOn) {
    switch (v) {
      case VAR.Grid: return gridPresent(s.inv) ? 1 : 0;
      case VAR.Soc: return s.socPct;
      case VAR.BatteryV: return s.inv.batteryVoltageV;
      case VAR.PvW: return s.inv.pvPowerW;
      case VAR.PvSurplusW:
        // Sin sumar el consumo propio, encender la carga se come el excedente y oscila.
        return s.inv.pvPowerW - s.inv.loadPowerW + (relayOn ? cfg.nominalW : 0);
      case VAR.LoadW: return s.inv.loadPowerW;
      case VAR.TimeOfDay: return s.minuteOfDay < 0 ? NaN : s.minuteOfDay;
      case VAR.Alarm: return s.inv.alarms ? 1 : 0;
    }
    return NaN;
  }

  function target(c, x, latched) {
    if (isNaN(x)) return false;
    switch (c.op) {
      case OP.Lt: return latched ? !(x > c.value + c.value2) : x < c.value;
      case OP.Gt: return latched ? !(x < c.value - c.value2) : x > c.value;
      case OP.Is: return (x >= 0.5) === (c.value >= 0.5);
      case OP.InWindow:
        return c.value <= c.value2 ? (x >= c.value && x < c.value2) : (x >= c.value || x < c.value2);
    }
    return false;
  }

  function holdS(c, latched) {
    return latched && c.op === OP.Is && c.value2 > 0 ? Math.trunc(c.value2) : c.holdS;
  }

  /** Un motor por relé, como RelayRules en el firmware. */
  function engine(cfg) {
    var st = [];
    for (var r = 0; r < cfg.rules.length; r++) {
      st.push([]);
      for (var i = 0; i < cfg.rules[r].conditions.length; i++) st[r].push({ latched: false, pending: false, sinceMs: 0 });
    }
    var initialized = false;

    function step(c, cs, sys, relayOn, nowMs) {
      var t = target(c, valueOf(c.var, sys, cfg, relayOn), cs.latched);
      if (!initialized && !cs.latched && (c.holdS <= SHORT_HOLD_S || !t)) {
        cs.latched = t;
        cs.pending = false;
      } else if (t === cs.latched) {
        cs.pending = false;
      } else {
        if (!cs.pending) {
          cs.pending = true;
          cs.sinceMs = nowMs;
        }
        if (nowMs - cs.sinceMs >= holdS(c, cs.latched) * 1000) {
          cs.latched = t;
          cs.pending = false;
        }
      }
      return cs.latched;
    }

    /** Devuelve {rule, action, type}; rule = -1 si manda la acción por defecto. */
    function evaluate(state, relayOn, nowMs) {
      var def = cfg.default || cfg.defaultAction;
      var out = { rule: -1, action: def, type: ACTION_TYPE[def.type] };
      for (var r = 0; r < cfg.rules.length; r++) {
        var all = true;
        var conds = cfg.rules[r].conditions;
        for (var i = 0; i < conds.length; i++) {
          all = step(conds[i], st[r][i], state, relayOn, nowMs) && all;
        }
        if (all && out.rule < 0) {
          out.action = cfg.rules[r].action;
          out.rule = r;
          out.type = ACTION_TYPE[out.action.type];
        }
      }
      initialized = true;
      return out;
    }

    return { evaluate: evaluate, reset: function () { initialized = false; } };
  }

  return { engine: engine, gridPresent: gridPresent, VAR: VAR, OP: OP, ACTION: ACTION, ACTION_TYPE: ACTION_TYPE };
});
