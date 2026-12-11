---
title: SmartRele
repo: smartRele
order: 5
related: loadpilot
year: 2026
description: A single-channel Wi-Fi relay for 110–120 VAC and 10 A loads, built around the ESP-12F. Open hardware, ordered fully assembled from JLCPCB.
tags: [ESP8266, KiCad, Mains, Power]
image: https://raw.githubusercontent.com/techmiguel/smartRele/main/docs/pcb_top.png
---

## What it is

A 66.5 × 49 mm, 2-layer board that switches a mains load from an ESP-12F. Isolated HLK-PM01 supply, fuse and varistor protection, a 16 A Omron relay, and every part on the top side — no hand soldering.

## Design highlights

- **Strict mains / low-voltage zoning** enforced by custom design rules: 4 mm between zones, 2 mm between mains nets. Measured minimum: 4.35 mm.
- **Antenna done right:** the ESP-12F antenna overhangs a cut-out, with no copper and no FR-4 below it.
- **Duplicated power path** on both copper layers, sized for 10 A with ~12 °C rise (IPC-2221).
- **Robust start-up:** RC delay on EN/RST and the relay held open during reset.
- **Programming header powered at 5 V**, not 3.3 V — the AMS1117's internal diode and the ESP8266's radio-calibration peaks both make 3.3 V adapters a bad idea.

## Enclosure

A parametric FreeCAD enclosure, checked for zero interference against the assembled board's 3D model.

| Closed | Open |
|---|---|
| ![Enclosure closed](https://raw.githubusercontent.com/techmiguel/smartRele/main/enclosure/img/enclosure_closed.png) | ![Enclosure open](https://raw.githubusercontent.com/techmiguel/smartRele/main/enclosure/img/enclosure_open_with_pcb.png) |

## Firmware

Web page and JSON REST API: manual control, timers, ON/OFF cycles and up to 16 weekly NTP schedules. OTA updates. Tasmota and ESPHome also work.

## Verification

DRC, ERC and schematic/PCB parity: 0 errors. Pinouts checked against datasheets with [kicad-verify](/projects/kicad-verify/), which uses this board as its reference.

> This board runs at mains voltage. Assembly and installation by qualified people only.
