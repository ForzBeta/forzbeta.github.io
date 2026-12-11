---
title: "A day with five relays"
permalink: /lab/loadpilot/
layout: lab
year: 2026
description: LoadPilot's rule engine, ported line by line and checked against the compiled firmware, deciding what stays on during a blackout.
---

# A day with five relays

LoadPilot's job is to decide, every cycle, which loads deserve the battery. Those decisions are not a dashboard feature — they are the product. Here the engine runs in the page against a simulated day: cut the grid and watch the freezer start rationing itself, the pump wait for surplus, the lights hold their window.

{% include loadpilot-demo.html %}

## The rules on screen

Each relay is one of the firmware's templates, built by `lib/core/Templates.h`:

| Relay | Template | What it decides |
|---|---|---|
| Freezer | `essentialRationing` | On with grid; on a blackout, 1 h on / 1 h off; under 40 % SOC, 1 h on / 5 h off |
| Pump | `solarSurplus` | On only above 800 W of surplus and 60 % SOC, with 200 W / 5 % hysteresis |
| Air conditioning | `gridOnly` | On only when the grid is present |
| Lights | `scheduleIf` | On between 19:00 and 23:00 if SOC is above 30 % |
| Emergency light | `onOutage` | On 30 s after the grid drops, inside 19:00–07:00 |

The "why" under each card is the rule that won this instant, with its conditions in plain words.

## Why you can trust the cards

The rules are not re-invented for the page. `tools/export_loadpilot.py` compiles `lib/core/Rules.cpp` — the same file the ESP8266 runs — with `g++`, feeds it **810 states** (including the exact boundaries at 40 %, 60 %, 800 W, 19:00 and 07:00) and records its decisions. The JavaScript port is then compared against those decisions:

```
freezer     162 casos · 0 fallos
pump        162 casos · 0 fallos
ac          162 casos · 0 fallos
lights      162 casos · 0 fallos
emergency   162 casos · 0 fallos
total: 810 casos · 0 discrepancias
PARIDAD OK
```

That is `tools/test_loadpilot_rules.mjs`. If the C++ changes and the port does not, the test fails.

## What is modelled and what is not

- **Modelled:** a solar bell from 07:00 to 19:00, 250 W of house base load, the nominal power of each relay, a battery that integrates (solar − load) at 92 % charging efficiency, and the battery protection from `Safety.h` (non-essential loads off under 20 % SOC).
- **Not modelled:** the relay's own compressor guard — the 300 s minimum off, the stall and welded-contact trips live in the *relay* firmware and are not part of the master's rule engine. Nor is the inverter's real Modbus behaviour.
- This is a scenario to exercise the rules, not an electrical simulation of an installation.

---

Next experiment: [the wake word, frame by frame](/lab/wakeword/) · [how long NEO lasts](/lab/autonomy/)
