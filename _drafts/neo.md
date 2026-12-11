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

A hackable, privacy-friendly Alexa alternative you can build on a breadboard. You say **"Hola NEO"**; a 16 KB int8 CNN recognises it **on the chip, offline**. A Python server on your PC — or a Raspberry Pi in the same box — transcribes the question, answers it and speaks back through the board.

![Current during one interaction](https://raw.githubusercontent.com/techmiguel/neo-robot/main/docs/metrics/consumo_20261024_preliminar/traza_interaccion.png)

## What runs where

The split is the design. The chip does the one thing that has to be instant and offline; everything that needs a bigger model lives across the wire.

```
ESP32-S3 · 8 MB flash · 8 MB octal PSRAM
  INMP441 ─I2S─▶ DC blocker ─▶ RMS VAD ─▶ MFCC 148×40 ─▶ CNN int8 (16 KB)
                                                          │ score ≥ 0.7618
                                                          ▼
  PCM 16 kHz mono ──WebSocket 8765──▶ Whisper ─▶ intent ─┬─▶ handler (weather, news, rates)
                                     LAN first          └─▶ LLM  ─▶ edge-tts ──▶ speaker
```

| Part | Where | Size |
|---|---|---|
| Wake word CNN (int8) | ESP32-S3, TFLite Micro + ESP-NN | 16,024 B |
| MFCC front-end | ESP32-S3, 23.7 KB buffer | 148 × 40 |
| STT | Server: Groq `whisper-large-v3-turbo`, faster-whisper as fallback | — |
| LLM | Server: `gpt-oss-20b` (Groq) or Ollama locally | — |
| TTS | Server: edge-tts `es-CU-ManuelNeural`, 16 kHz PCM | — |
| App image | ESP32-S3, 8 MB flash partition | 3.25 MB (1.1 MB are error phrases) |

## The numbers

All of these come from the board. Method and raw data are linked in each row's source file.

| Metric | Value | How |
|---|---|---|
| Wake-word test accuracy | **95.7 %** | 302 clips, two speakers, int8 |
| True / false positive per window | 95.6 % / 0.6 % | threshold 0.7618 |
| Inference, ESP-NN kernels | 0.32–0.40 s | 2.6 s with the reference kernels |
| "Hola NEO" → confirmation | **1.1 s** | median of 9 runs over two days |
| Word error rate | 3.1 % cloud / 5.1 % streaming local | 31 phrases, accents ignored |
| Intent accuracy | 96.8 % regex / 100 % on the 25/10 run | 31 phrases |
| Free-question latency | 5.7 s median (p90 8.0 s) | cloud; local 8.8 s |
| Current, rest and listening | 119 mA mean, 249 mA peak, 0.60 W | INA219 at 5 V |
| Current, capturing | 137 mA | wake word + inference |
| Current, sending audio | 153 mA (408 mA peak) | Wi-Fi upload |
| Current, speaking | 302 mA (797 mA peak) | 1.44 W mean |
| Firmware | 8 MB flash, 3.25 MB app | `default_8MB.csv`, JEDEC verified |

## Four decisions that cost something

**Only the wake word runs on the chip.** Commands live on the server and grow without reflashing. The cost is absolute: without the network NEO can hear its name and nothing else. That trade was taken knowingly — an on-device ASR small enough for 8 MB would have raised the word error rate by more than the network adds.

**Inference buffers live in internal SRAM, not PSRAM.** The first version kept them in PSRAM and the watchdog fired: PSRAM access while Wi-Fi is active stalls long enough to trip it. The cost is scarce SRAM, which is why the MFCC buffer is 23.7 KB and the arena 150 KB — every kilobyte was argued with.

**Keywords before the LLM.** Weather, crypto, news and exchange rates are regex-routed to handlers and never reach the model: faster, free, and impossible to hallucinate. The cost shows up in the logs — *"tiempo de josé martín"* is one of the phrases the router misreads as a weather request.

**One WebSocket, LAN first, cloud as fallback.** The same binary talks to a PC in the same room and to a Hugging Face Space when you're away. The cost: the cloud path can't do WebSockets (the Space build was abandoned), so remote use depends on the local server being reachable.

## What doesn't work yet

- **Unseen speakers.** The 95.7 % is two speakers. On voices outside the training set, true-positive rate drops to 71–77 %. This is the honest limit of the model, and the reason the project ships the training pipeline instead of the recordings.
- **No authentication on the WebSocket.** Anyone on the LAN can open the port and talk to the server. Fine at home, not fine anywhere else.
- **OTA rollback is implemented but was never run on a board.** It's marked done in the roadmap and untested in practice — which is not the same thing.
- **Battery gauge is deliberately absent.** A resistor divider was too imprecise to be useful; the TP4056 protection cuts out instead, without warning.
- **Latency headline withdrawn.** The 2.57 s local figure that circulated earlier came from three samples; it was removed from the README rather than dressed up.

## The board

NEO Lite is the compact version of the breadboard build: **31 × 43 mm, 2 layers**, ESP32-S3-WROOM-1-N16R8, MAX98357A amplifier, USB-C, I²S mic and OLED headers — 35 footprints, 180 pads, 82 vias, two ground zones.

The full hub (Raspberry Pi CM5 carrier, 88 × 70 mm, 4 layers, Yocto image with whisper.cpp, llama.cpp and Piper as systemd services) is designed and **not clean**: 38 DRC errors, 77 warnings and 145 unconnected items on the current file. It is published that way on purpose — [kicad-verify](/projects/kicad-verify/) exists because of boards like this one.

## Evidence

- [Wake-word experiments and confusion matrix](https://github.com/techmiguel/neo-robot/tree/main/docs/metrics/wake_word_20261020) — 302 clips, thresholds, per-window rates.
- [Conversation runs](https://github.com/techmiguel/neo-robot/tree/main/docs/metrics/validacion_20261024) — 31 phrases, every server variant, WER and latency.
- [Power measurement](https://github.com/techmiguel/neo-robot/blob/main/docs/experimento-consumo.md) — method, INA219 setup, per-state traces.
