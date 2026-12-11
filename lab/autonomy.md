---
title: "How long does NEO last?"
permalink: /lab/autonomy/
layout: lab
year: 2026
description: NEO's battery life, computed from the measured current of every state — with the one assumption it cannot avoid yet.
---

# How long does NEO last?

An always-listening device has a boring, brutal energy budget: almost all of it goes to *listening*. This calculator uses the currents measured on the real board, state by state, to show where the pack goes and what it would take to change it.

{% include autonomy-calc.html %}

## Where the numbers come from

Every state was measured with an INA219 at NEO's 5 V input, with the board powered as the finished product (3 × 18650 → TP4056 → MT3608 → 5 V pin, no USB). The durations are the means of one complete interaction in that same session.

| State | Current | Seconds per interaction |
|---|---|---|
| Listening for the wake word | 118.9 mA (0.60 W) | the rest of the day |
| Wake word + inference | 137.4 mA | 3.9 s |
| Recording the question | 131.0 mA | 8.2 s |
| Sending audio over Wi-Fi | 153.1 mA | 1.4 s |
| Waiting for the answer | 135.1 mA | 7.5 s |
| Speaking the answer | 301.7 mA | 2.2 s measured, yours to change |

Peaks are higher — 797 mA while the speaker is loud — but the pack is sized on the average.

## What is measured and what is assumed

- **Measured:** the currents and durations above, the 5 V rail (5.009 V mean), and the pack topology.
- **Assumed:** the boost efficiency, **0.85**. It is the experiment's own placeholder, and the reason the definitive measurement moves the INA219 to the battery side: from there, efficiency stops being a variable.
- **Not done yet:** a full discharge. Until that runs, this is an estimate with a known assumption, not a promise.
- **Not modelled:** cell ageing, cold, and spurious wake words. A false activation costs the same as a real one, which is why the false-positive rate is being measured separately.

## The shape of the problem

The interesting part is not the number, it is the ratio. At 30 interactions a day, speaking and networking together are a rounding error next to 24 hours of listening at 118.9 mA. That is why the roadmap's power work is not "make inference faster" — it is *sleep*: Wi-Fi off, CPU at 80 MHz, and a wake word that keeps working while everything else is asleep.

Move the sliders and watch the day counter barely react. That is the measurement talking.

---

Next experiment: [the wake word, frame by frame](/lab/wakeword/) — the same board's detector running in your browser.
