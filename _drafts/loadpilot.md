---
title: LoadPilot
repo: LoadPilot
order: 4
related: smartrele
year: 2026
description: A load manager for hybrid solar inverters that stretches the battery through grid outages. Piloted at home, sold to a client.
tags: [ESP8266, Modbus, Solar, C++]
---

## The problem

During long grid outages a home on a solar inverter drains its battery on whatever happens to be plugged in. The inverter's SOC reading is useless without a communicating BMS: it says 100 % at 26.2 V, which is about 40 % real.

## What it does

A master node reads the inverter over Modbus, estimates the real state of charge and switches [SmartRele](/projects/smartrele/) relays according to per-load rules.

- **Reads the inverter, never writes to it.** Only Modbus functions `0x03`/`0x04` can be built; anything else is rejected before it reaches the wire, and a self-test checks it on every boot.
- **Own SOC estimator**, because the inverter's own number is the thing that fails.
- **Rules per relay**, evaluated every cycle: 7 rules × 3 conditions, 12 bytes per condition, short hold 300 s.
- **Grid-return guarantee:** grid presence confirmed from two independent signals; loads always come back with the grid.
- **Works without internet.** Local web UI with 7 days of history; the network only adds NTP and Telegram.

## The estimator

This is the part that makes the product work, so it is worth being precise:

| Quantity | Value |
|---|---|
| Pack | 100 Ah, 8 or 16 cells |
| Full charge | 28.4 V (8S), current ≤ 3 A held 5 min |
| Rest correction | \|I\| < 1.5 A for 15 min |
| Daily drift correction | blend 0.02, maximum step 60 s |
| Coulombic efficiency | 0.9 |
| Rest load | 30 W |
| Accuracy | ±10–15 %, limited by 1 A current resolution |
| Cut-off | 20 %, release at +5 %, 10 s stagger, 3000 W total |

The inverter reports current with 1 A of resolution, so integration alone drifts. The estimator blends coulomb counting with a resting-voltage correction, and resets at a verified full charge. It is honest about its ceiling: **±10–15 %**, which is enough to decide "turn the freezer off now" and not enough to report a battery percentage to a client.

## Numbers

| Metric | Value |
|---|---|
| Control core | Pure C++, no `Arduino.h` in `lib/core`, 151 host tests in 13 suites + 47 Python tests for the simulator |
| Images | 681,904 B (0.4.1, D1 Mini) · 1,415,120 B (ESP32-S3 build) |
| RAM, ESP32-S3 | 291,380 B heap at boot, 157,824 B with Telegram, 121,992 B minimum, 3,764 B stack |
| History | 10,080 samples (7 days) + 2,000 events, 20/16 B each, ≈197 KB, flushed every 10 min |
| Modbus | Sumry: 2400 8N1, slave 5, 61 registers in two blocks, ≈810 ms per cycle |
| Relays | 2 on the D1 Mini, 8 on the ESP32-S3 |
| Latency | read every 5 s, stale after 30 s, SOC saved every 5 min |

## Decisions with a cost

**Read-only Modbus, forever.** The vendor app writes settings with `0x06`; this firmware refuses anything but `0x03`/`0x04`. Cost: grid presence and operating mode have to be *inferred* (80 V or mode 4) instead of asked for, and the inference is a rule in `Rules.h`, not a register read.

**A pure-C++ core, tested on the PC.** Rules, SOC estimator, safety, reconciler, history format, relay protocol and the web API live in `lib/core` and must not include `Arduino.h`. The Arduino side is thin: Modbus, Wi-Fi, relays, flash. Cost: time and data are injected as parameters, and the simulator wraps the same code — which is why 151 host tests run in seconds instead of on a board.

**ESP-NOW instead of HTTP to the relays.** HTTP blocks up to 4 s per request and needs a router; ESP-NOW is direct, authenticated with HMAC-SHA256 and one-time nonces. Cost: about 3 KB more RAM and a custom protocol that has to be kept in sync with the relay firmware (`scripts/sync_lplink.py` checks the copy).

## What is not validated

- **Registers marked SIN VALIDAR** in `SumryDriver.cpp`: 4503–4505, 4512/4513, 4516, 4557. They are read, not trusted.
- **SRNE/Bluesun**: state register `0x0210` and the sign of `0x0102` are unconfirmed.
- **The 14-day pilot checklist** was never closed; results are from short runs.
- Without an inverter attached, **100 % of reads fail** — by design, but it means the "no inverter" path is the best-tested one.
- The 197 KB history figure is arithmetic on the record size, not a flash measurement.

## Deployments

- **Home pilot:** ECO-LV 3.6 kW, 24 V LiFePO4, one relay.
- **Client:** Bluesun SPI-10K-UP, three freezers, four SmartRelés; quoted at $279, 4–6 weeks, 10 A relays on a ≤20 A branch. 240 V L1–L2 loads were excluded from scope in writing.

## Evidence

- `docs/ARCHITECTURE.md` — layers, control cycle, persistence and atomic writes.
- `docs/adr/` — 23 decision records, including the read-only Modbus rule and the ESP-NOW switch.
- `docs/inverters/sumry.md` — register map with the validated/unvalidated split.
- `docs/PILOTO.md` — the pilot checklist, including the parts still unchecked.
