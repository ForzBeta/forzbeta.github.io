---
title: Cell tester
repo: Tester18650
order: 9
related: loadpilot
year: 2025
description: A bench cycler for 18650 cells — charge, constant-current discharge, and a first version whose current loop never reached its setpoint.
tags: [ATmega328P, INA219, Power, Bench]
---

## What it is

A bench tool for 18650 cells: charge through a TP4056, then discharge at constant current while integrating mAh and mWh, with everything on an SSD1306 and a 1 Hz CSV over serial.

The load is not a resistor. An IRF520 in its linear region sets the current, driven by PWM through an RC filter, closed by a PI loop running every 50 ms:

```
setpoint (mA) ──▶ PI (KP 18, KI 6, clamp ±30) ──▶ PWM 0–255 ──▶ RC ──▶ gate
                                                        │
          INA219 ──▶ V, I, mAh, mWh, R_int ◀────────────┘
```

## The bug, and what it cost

The first build never reached its 1.000 A setpoint. Measured over a full log: **195–260 mA with the PWM pinned at 255 from the first second**. The gate tops out at 4.54 V and the IRF520's threshold is around 4.3 V, so the MOSFET was barely conducting when the software had already run out of duty cycle. The loop was not unstable — it was saturated.

After 328 s the current collapsed to 0–3 mA with the PWM still at 255 and the cell at 3.684 V, and the log stops at 413 s with 21.56 mAh accumulated. The 2.80 V cut-off was never reached, so there is no discharge curve and no capacity figure from that run.

The lesson is the one that keeps repeating: **a control loop needs an actuator margin check before it needs tuning.** A 47 µF capacitor and a 10 kΩ pull-down do not fix a MOSFET that cannot conduct at the voltage the software believes it is applying.

## Numbers

| Item | Value |
|---|---|
| Cell test current | 1.000 A setpoint (reached: 195–260 mA) |
| PI loop | 50 ms, KP 18, KI 6, integral clamp ±30 |
| Sensing | INA219 at 0x40, internal 0.1 Ω shunt, `setCalibration_32V_2A` |
| Display | SSD1306 128×64 at 0x3C, 500 ms refresh |
| Log | CSV `phase, elapsed_s, V, mA, mAh, mWh, pwm` at 1 Hz, 115200 baud |
| Charge | TP4056, 50 mA end threshold |
| Internal resistance | 100 ms pulse at PWM 80 |

## v2

The second revision is a debug fork rather than a new design: discharge-only boot, inverted output for an NPN driver, serial commands (`p=`, `r=`, `a=`), 9600 baud, PI saturation warnings, and a Proteus layout. It also logs `analogRead` on a pin configured as an output — a bug that survived into the file.

## What I would do differently

- Choose the pass element from the gate-drive budget first: a logic-level MOSFET, or a gate driver with a charge pump, not an IRF520 on a 5 V rail.
- Verify the loop in the simulator with the real transistor model before soldering.
- Log the PWM duty *and* the gate voltage, so saturation is visible in the data instead of inferred afterwards.
- Calibrate the shunt instead of shipping `CAL_FACTOR = 1.0`.

## Status

Bench tool, unfinished. No published capacity measurements: the only full log is the saturated run above, and that is what the repo contains.
