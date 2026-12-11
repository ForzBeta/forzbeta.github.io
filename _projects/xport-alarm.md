---
title: XPort Alarm System
repo: xport-alarm-system
order: 7
related: siac
year: 2026
description: An 8-zone alarm system on a C8051F320 with Ethernet over a Lantronix XPort, plus a Python app for remote administration.
tags: [8051, Ethernet, C, Python]
---

## What it is

A complete security system: firmware on a Silicon Labs C8051F320 watches 8 alarm zones and 8 supervision lines that detect cut or disconnected sensor wires. A Lantronix XPort bridges its UART to Ethernet, and a desktop app monitors and controls several devices over the network.

```
P1[0..7]  ← alarm sensors (normally closed)
P2[0..7]  ← wire-cut detectors
P0.0      ← IP reset button (hold 3 s)
UART0 ↔ XPort ↔ TCP :10001 ↔ PC app
```

## Protocol

Plain text, `\r\n`-terminated, easy to debug with any TCP client.

| Firmware → PC | Meaning |
|---|---|
| `Z<n>:<s>` | Zone n changed state |
| `!Z<n>` | Alarm in zone n |
| `C<n>:<s>` | Sensor wire connected / cut |

| PC → firmware | Action |
|---|---|
| `S` | Full status |
| `R` | Reset alarm |
| `E <n>` / `D <n>` | Enable / disable zone |

## PC application

Python + Tkinter: real-time view of the 8 zones, per-zone enable, device names per IP, event history with CSV export, admin/operator roles and automatic reconnection. Ships as a Windows `.exe`.
