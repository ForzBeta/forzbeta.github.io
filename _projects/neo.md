---
title: NEO
repo: neo-robot
order: 2
related: gesture-recognition
year: 2026
description: An open-source ESP32-S3 voice assistant with an offline wake word, Whisper, a local LLM and streaming speech. Every number measured on the real board.
tags: [ESP32-S3, TinyML, LLM, Voice]
image: https://raw.githubusercontent.com/techmiguel/neo-robot/main/docs/metrics/consumo_20261024_preliminar/traza_interaccion.png
---

## The idea

A hackable, privacy-friendly Alexa alternative you can build on a breadboard. You say **"Hola NEO"**; a 15 KB TinyML model recognises it **on the chip, offline**. Then a Python server on your PC transcribes the question, answers it with a local LLM and speaks back through the board.

```
ESP32-S3: mic → wake word (TFLite Micro + ESP-NN) → VAD
              ── PCM 16 kHz over WebSocket ──▶
Server:   Whisper → intent ─┬─ command → real APIs
                            └─ question → LLM (Ollama / Groq)
          → TTS by fragments ── streamed back ──▶ speaker
```

## Key decisions

- **Only the wake word runs on the chip.** Commands live on the server and grow without reflashing.
- **Keywords before the LLM.** Weather, crypto, news and exchange rates skip the LLM: faster, free, no hallucinations.
- **Streaming.** LLM tokens are cut into phrases, synthesised and played as soon as each one is ready.
- **Inference buffers in internal SRAM.** PSRAM access with Wi-Fi active tripped the watchdog.

## Measured results

| Metric | Value |
|---|---|
| Wake word test accuracy (int8) | 95.7 % |
| Inference with ESP-NN kernels | 0.32–0.40 s (2.6 s without) |
| End of "Hola NEO" → answer | **1.1 s** median |
| Word error rate (cloud / local) | 3.1 % / 5.1 % |
| Idle power, listening | 0.60 W |

![Wake word confusion matrix](https://raw.githubusercontent.com/techmiguel/neo-robot/main/docs/metrics/wake_word_20261020/matriz_confusion_int8.png)

The wake word also runs in your browser, with the same front-end and the same weights: [try it on a real clip or your own voice](/lab/wakeword/). And the measured currents become a battery estimate here: [how long NEO lasts](/lab/autonomy/).

## Failure modes, handled

Every error message is prerecorded in the firmware, so NEO can tell you the server is down without a server. Wi-Fi sleeps after 10 min idle and the CPU drops to 80 MHz while the wake word keeps listening.

A compact custom PCB (NEO Lite, 31 × 43 mm) is designed in KiCad and ready for assembly.
