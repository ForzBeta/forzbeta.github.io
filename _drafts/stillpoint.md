---
title: Stillpoint
repo: stillpoint
order: 1
related: neo
year: 2026
description: A privacy-first ceiling sensor that counts people, knows their posture and reports falls — with a 60 GHz radar instead of a camera.
tags: [mmWave, Matter, KiCad, C]
image: https://raw.githubusercontent.com/techmiguel/stillpoint/main/docs/img/exploded.png
---

## The problem

Fall detection in a home usually means a camera on the ceiling or a pendant nobody wears. Commercial radar sensors avoid the camera but lose people who sit perfectly still, count ceiling fans as people and see ghosts in mirrors.

## What it does

- **Sees the room, never the person.** A 60 GHz FMCW radar (Infineon BGT60TR13C, 1 TX / 3 RX) measures where people are and how they move. No camera, no microphone.
- **Finds people who are still** by the motion of their chest as they breathe.
- **Counts, tracks posture and reports falls** from a single data stream.
- **Runs entirely on the device** (EFR32MG26) and reports over **Matter on Thread**: no cloud, no account, works with Home Assistant.

## The numbers

| Domain | Value | Source |
|---|---|---|
| RF band | 60.0–61.25 GHz, 1.25 GHz sweep | `firmware/src/radar_limits.h` |
| Range resolution | 0.12 m | 1.25 GHz bandwidth |
| Frame | 3 RX × 32 chirps × 128 samples at 10 Hz | `dsp.h` |
| Range bins | 64 real bins, 7.7 m | 128 samples at 2 MS/s |
| Velocity | ±3.5 m/s, 0.22 m/s per bin | 32 chirps of 350 µs |
| Duty cycle | 11 %, EIRP 10 dBm | `radar_limits.h` |
| Detection | CA-CFAR 14 dB, 4 training / 1 guard cell | `dsp.c` |
| Range gate | 0.35 m to ≈4.77 m | `dsp.c` |
| Fall decision | p_fall ≥ 0.50, vz ≤ −0.80 m/s, z_floor 0.55 m, 4 s confirm | `decision.c` |
| Classifier | int8 CNN, every 0.5 s, 15,984 B | `model_data.h` |
| Board | Ø60 mm, 4 layers, 74 parts, 897 mm of track, 164 vias | `docs/hardware.md` |
| Enclosure | Ø64.8 × 23.73 mm, radome 1.478 mm | `mechanical/cad/checks.json` |
| Power | ≈60 mA average, 410 mA peak at 3.3 V | `docs/hardware.md` |

## Signal chain

```
ADC (3 RX × 32 chirps × 128 samples, 10 Hz)
  → range FFT ─┬─ motion path: MTI + Doppler + CFAR + angle
               └─ micro-motion: 10 s of phase → breathing
  → tracks with room logic (doors, occlusion, ghosts)
  → int8 CNN (15.6 KB) every 0.5 s → fail-safe decision → Matter
```

## Three decisions that cost something

**Two detection paths instead of one.** The motion path alone loses a person who stops moving, which is exactly the person you are worried about. The micro-motion path keeps 10 s of phase history and looks for 0.1–2 Hz — breathing — against anything faster than 3 Hz. The cost is measurable: **+0.4 M cycles per frame and 48 KB of RAM** on a 78 MHz chip, which is why the rest of the firmware is written the way it is.

**One chip, not two.** The obvious architecture is EFR32 for radio plus Ethos-U55 for inference. Instead, everything runs on a single EFR32MG26: one Matter/Thread/BLE stack, one firmware, one BOM. The cost is a soft limit — about 0.1 M MAC per inference and no real NPU — so the classifier had to be small enough to be boring.

**A fall needs the model *or* a fast descent, never a single signal.** If the classifier says fall but nothing moved fast, or something fell fast but the person walked away within 4 s, the output is **uncertain**, not alarm and not silence. Resolving can take up to 15 s. That delay is the price of not crying wolf to someone's daughter at 3 a.m.

## What is measured and what is estimated

This matters more than the numbers themselves:

| | Status |
|---|---|
| RF parameters, board, enclosure, antenna–radome distance | Measured or derived from geometry |
| Model size and hash | Measured, pinned in firmware |
| Cycle count, RAM, power | **Estimated** — the docs label them "measured in F2" |
| Accuracy on real people | **Not measured.** Only synthetic demo scenarios exist |

## Known risks

The project keeps a risk register instead of a feature list (`docs/plan.md`):

| # | Risk | Mitigation in place |
|---|---|---|
| R1 | The simulator is optimistic | Real captures before any accuracy claim |
| R2 | A fan is counted as a person | 20 s interferer learning |
| R3 | Two still people within ±6 cm merge | Documented, unresolved |
| R4 | Identity swaps when paths cross | Track gating, 0.8 m |
| R5 | MVP and RAM unproven | F2 bring-up |
| R6 | Bed vs fall confusion | Posture class + floor height |
| R8 | Falls are simulated only | Field data before release |
| R9 | Radome detuning shifts the antenna | Coupon measurements |

## The board

| Top | Bottom (radar) |
|---|---|
| ![Board top](https://raw.githubusercontent.com/techmiguel/stillpoint/main/docs/img/board_top.png) | ![Board bottom](https://raw.githubusercontent.com/techmiguel/stillpoint/main/docs/img/board_bottom.png) |

Ø60 mm, 4 layers. The radar's 0.5 mm-pitch BGA sits on the bottom face with a solid ground on L2, a ground island on L3 under the chip and a custom DRC rule keeping every other net away. Each radar supply is a straight lane through its π filter, smallest capacitor closest to the ball.

## The enclosure

The bottom of the 3D-printed puck *is* the radome: a slab exactly half a wavelength thick inside PETG (1.48 mm), so the signal passes with ~0.15 dB of loss. The FreeCAD model loads the real board STEP and checks nothing sits in the antennas' field of view.

![Enclosure section and radome](https://raw.githubusercontent.com/techmiguel/stillpoint/main/docs/img/mechanics.png)

## Evidence

- `docs/architecture.md` — block diagram, compute budget, the two-path argument.
- `docs/plan.md` — risk register and what each risk needs to close.
- `contracts/features_v1.yaml` — the 66-byte record that crosses from DSP to decision.
- `mechanical/cad/checks.json` — interference and antenna clearance, machine-checked.

> Not a medical device. A fall alert is a notification, never the only safety measure.
