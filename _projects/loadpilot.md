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

A master node reads the inverter over Modbus, estimates the real state of charge and switches [SmartRele](/projects/smartrele/) Wi-Fi relays according to per-load rules.

- **Reads the inverter, never writes to it.** Only Modbus functions `0x03`/`0x04` can be built; anything else is rejected, and a self-test checks it on every boot.
- **Own SOC estimator:** coulomb counting from the inverter current, corrected with resting voltage, reset at full charge.
- **Rule engine per relay:** essential loads with rationing, duty cycles, SOC thresholds with hysteresis, critical cut-off, total power limit with staggered switching.
- **Grid-return guarantee:** grid presence confirmed from two independent signals; loads always come back with the grid.
- **Works without internet.** Local web UI with 7-day history; internet only adds NTP and a Telegram bot.

## Architecture

The control core is portable C++ behind swappable interfaces, so the same logic runs against the real inverter, a simulator and host unit tests.

```
lib/core/      config, SOC estimator, rules, safety, history (no Arduino)
lib/sim/       simulated inverter and relays
lib/inverter/  read-only Modbus RTU driver
lib/relay/     SmartRele HTTP client
```

All of it fits an ESP8266: TLS for Telegram with ~12 KB of free heap, history in flash blocks, boot guard and safe mode.

## Deployments

- Home pilot: ECO-LV 3.6 kW, 24 V LiFePO4.
- Client: Bluesun SPI-10K-UP installation with four freezers.
