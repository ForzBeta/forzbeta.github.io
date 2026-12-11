---
title: SmartRele
repo: smartRele
order: 5
related: loadpilot
year: 2026
description: A single-channel Wi-Fi relay for 110–120 VAC and 10 A loads, three board revisions deep — including the one that removed the isolation transformer on purpose.
tags: [ESP8266, KiCad, Mains, Power]
image: https://raw.githubusercontent.com/techmiguel/smartRele/main/docs/pcb_top.png
---

## What it is

A mains relay you can order assembled. One output, one ESP, a web page and a JSON API; no cloud, no account, no app. It has been through three revisions, and the interesting part is what changed between them — because the second one removes a transformer that safety advice says you should never remove.

## Three revisions, three bets

| | v3.2 — shipped | v4.0 — current | v5.0 — designed |
|---|---|---|---|
| Radio | ESP-12F | ESP-12F | ESP32-C6-MINI-1 |
| Supply | HLK-PM01, **isolated** | LNK3206D buck, **non-isolated** | same as v4 |
| Board | 66.5 × 49 mm | 66 × 44 mm | 62 × 44 mm target |
| Switching | Omron 16 A | Omron G5RL-1A-E-HR, 16 A | same, plus BL0942 metering |
| Extra | — | 10 Ω fusible, MOV | 3 × 1 mΩ shunts, TMP390 cut-off |
| Status | Built and verified | Not manufactured | Not built, firmware never ran |

**The bet in v4: no isolation transformer.** The HLK-PM01 costs volume — about 5 mm of height and a good chunk of board — and the project needed to fit a standard enclosure. The LNK3206D high-side buck replaces it, and the price is explicit: **the whole board sits at mains potential**, the enclosure stops being optional, and the board must be powered down before J3 is touched. That is written in the changelog, not hidden in a schematic note.

## Numbers

| Metric | Value | Source |
|---|---|---|
| Board (v4) | 66.00 × 44.00 mm, 2 layers, 1.6 mm | Edge.Cuts, KiCad |
| BOM | 46 designators (v4), 73 (v5) | `fab/BOM_JLCPCB.csv` |
| Mains clearance | 2.5 mm mains, 1.2 mm HV→LV, 0.5 mm to edge | `.kicad_dru` |
| Terminal pads | 2.4 mm across a routed slot | `.kicad_dru` |
| Relay | 16 A / 250 VAC, 1/2 HP at 120 VAC, 5 V 80 mA coil, 6,000 ops | datasheet |
| Fabrication | $38.20 for 5 boards, 2 oz; PCBA +$25.56 setup, +$8.21 stencil | `docs/v5/R2_report.md` |
| Firmware | 1.6.0 on ESP-12F, ~65 % of a 1.94 MB OTA slot | `firmware/README.md` |
| Guard limits (C6) | 300 s minimum off, ≤ 6 operations per hour | `lib/guard/Guard.h` |

## What the design rules do

Four millimetres between zones is easy to say and hard to hold. The board enforces it as a **voltage-domain rule set**: nets are tagged mains or low voltage, the DRC rule file sets the distances, and the terminal pads — where the rule cannot be met — are bridged by a **routed slot** that restores creepage physically instead of on paper. The minimum measured gap is 4.35 mm on the isolated revision, 2.5 mm on the non-isolated one, and both numbers are in the repo next to the rule that produced them.

The antenna is the other rule people get wrong: the ESP-12F antenna overhangs a cut-out with no copper and no FR-4 beneath it, because "keep clear" means nothing if the ground plane still sits under the radiator.

## Decisions with a cost

**Relay on a non-strap GPIO with a pull-down.** GPIO5 was chosen because it has no boot function; v5 moves to IO14 because IO6 has a 45 kΩ boot pull-up that would energise the coil at reset. The cost is a pin you might have wanted for something else — cheaper than a relay that chatters every time the board resets.

**Programming header at 5 V, not 3.3 V.** The AMS1117's internal diode and the ESP8266's calibration peaks make 3.3 V adapters unreliable. Cost: you cannot power the board from a 3.3 V programmer, which is what most of us reach for first.

**ESP-NOW instead of Wi-Fi for the LoadPilot link.** Pairing needs no router, packets are authenticated with HMAC-SHA256 and one-time nonces, and firmware updates travel over the air in 200-byte pieces that are only installed if size, SHA-256 and the image header match. Cost: **authenticated, not encrypted** — a neighbour can watch the relay's state, not change it.

## What is not done

- **v4.0 was never manufactured.** The design, DRC, Gerbers and BOM are finished; no board exists.
- **v5.0 firmware builds and never ran on a v5 board.** The compressor guard is compiled, unit-tested and unproven.
- Missing from v5: BL0942 CF1 interrupt, NTC trip at 75 °C, coil-sense check, calibration and operation count persisted to flash.
- The enclosure is parametric and interference-checked, and **not certified** for anything.
- Residual risks R-1 to R-6 are accepted in writing in `docs/v5/R2_report.md` rather than silently dropped.

## Verification

DRC, ERC and schematic/PCB parity run through [kicad-verify](/projects/kicad-verify/), which was written against this board: 23 defects seeded into a real fabrication, 21 of them blocking the fab gate, and the unmodified board passing.

> This board runs at mains voltage. Assembly and installation by qualified people only.
