// =============================================================================
// loadpilot_rules_ref.cpp — Banco de pruebas nativo del motor de reglas REAL.
//
// Compila lib/core/Rules.cpp tal cual (sin tocar una línea) y lo alimenta con
// los casos de tools/loadpilot_cases.txt, que genera tools/export_loadpilot.py.
// Escribe por stdout:
//   - un JSON con las 5 configuraciones (construidas con lib/core/Templates.h)
//   - una línea por caso con la decisión: ruleIdx actionType onS offS
//
// Con eso el port a JS se compara contra el C++, no contra el README.
//
// Compilar (desde B:/dev/InversorMaestro):
//   g++ -std=c++11 -O2 -I lib/core tools/loadpilot_rules_ref.cpp lib/core/Rules.cpp -o tools/ref.exe
// =============================================================================
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cmath>

#include "Rules.h"
#include "Templates.h"
#include "InverterDriver.h"

using namespace templates;

static RelayConfig configs[5];
static const char* kinds[5] = {"freezer", "pump", "ac", "lights", "emergency"};

static void buildConfigs() {
  // Nevera: con red encendida; sin red, rutina normal (1 h sí / 1 h no);
  // SOC bajo → rutina austera (1 h sí / 5 h no). Plantilla essentialRationing.
  configs[0] = essentialRationing("Freezer", Action::cycle(3600, 3600), Action::cycle(3600, 18000),
                                  40.0f, 5.0f, false, 0.0f, {});

  // Bomba: solo con excedente solar (> 800 W) y batería por encima del 60 %.
  configs[1] = solarSurplus("Pump", 600.0f, 800.0f, 60.0f, 1200);

  // Aire acondicionado: solo cuando hay red.
  configs[2] = gridOnly("AC");

  // Luces: 19:00–23:00 si el SOC lo permite.
  configs[3] = scheduleIf("Lights", 19 * 60, 23 * 60, 30.0f);

  // Luz de emergencia: se enciende sin red (confirmado 30 s) dentro de 19:00–07:00.
  configs[4] = onOutage("Emergency", 600, 19 * 60, 7 * 60);
}

static void printAction(const Action& a) {
  const char* t = a.type == ActionType::On ? "on" :
                  a.type == ActionType::Off ? "off" :
                  a.type == ActionType::Cycle ? "cycle" : "onfor";
  printf("{\"type\":\"%s\",\"onS\":%u,\"offS\":%u}", t, (unsigned)a.onS, (unsigned)a.offS);
}

static void printConfigs() {
  printf("{\"relays\":[");
  for (int r = 0; r < 5; r++) {
    const RelayConfig& c = configs[r];
    if (r) printf(",");
    printf("{\"kind\":\"%s\",\"name\":\"%s\",\"essential\":%s,\"nominalW\":%.1f,"
           "\"minOnS\":%u,\"minOffS\":%u,\"default\":",
           kinds[r], c.name, c.essential ? "true" : "false", (double)c.nominalW,
           (unsigned)c.minOnS, (unsigned)c.minOffS);
    printAction(c.defaultAction);
    printf(",\"rules\":[");
    for (int i = 0; i < c.nRules; i++) {
      const Rule& rl = c.rules[i];
      if (i) printf(",");
      printf("{\"action\":");
      printAction(rl.action);
      printf(",\"conditions\":[");
      for (int k = 0; k < rl.nCond; k++) {
        const Condition& cd = rl.cond[k];
        if (k) printf(",");
        printf("{\"var\":%d,\"op\":%d,\"value\":%.4f,\"value2\":%.4f,\"holdS\":%u}",
               (int)cd.var, (int)cd.op, (double)cd.value, (double)cd.value2, (unsigned)cd.holdS);
      }
      printf("]}");
    }
    printf("]}");
  }
  printf("]}\n");
}

int main(int argc, char** argv) {
  buildConfigs();
  printConfigs();

  const char* path = argc > 1 ? argv[1] : "tools/loadpilot_cases.txt";
  FILE* f = fopen(path, "r");
  if (!f) { fprintf(stderr, "no cases at %s\n", path); return 1; }

  int cases = 0;
  if (fscanf(f, "%d", &cases) != 1) return 1;

  for (int i = 0; i < cases; i++) {
    int relayIdx;
    double soc, pv, load, battV, battA, gridV;
    int gridFlag, alarms, minute, relayOn;
    if (fscanf(f, "%d %lf %lf %lf %lf %lf %lf %d %d %d %d", &relayIdx, &soc, &pv, &load,
               &battV, &battA, &gridV, &gridFlag, &alarms, &minute, &relayOn) != 11) {
      fprintf(stderr, "case %d malformed\n", i);
      return 1;
    }

    SystemState s;
    s.socPct = (float)soc;
    s.minuteOfDay = (int16_t)minute;
    s.inv.pvPowerW = (float)pv;
    s.inv.loadPowerW = (float)load;
    s.inv.batteryVoltageV = (float)battV;
    s.inv.batteryCurrentA = (float)battA;
    s.inv.gridVoltageV = (float)gridV;
    s.inv.gridFlag = (int8_t)gridFlag;
    s.inv.alarms = (uint16_t)alarms;

    // Misma foto durante 400 s: deja que histéresis y confirmaciones se asienten.
    RelayRules engine;
    Decision d;
    for (int t = 0; t <= 80; t++) d = engine.evaluate(configs[relayIdx], s, relayOn != 0, (uint32_t)t * 5000u);

    printf("%d %d %u %u\n", (int)d.rule, (int)d.action.type, (unsigned)d.action.onS, (unsigned)d.action.offS);
  }
  fclose(f);
  return 0;
}
