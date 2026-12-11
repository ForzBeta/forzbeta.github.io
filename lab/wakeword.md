---
title: "Hola NEO, frame by frame"
permalink: /lab/wakeword/
layout: lab
year: 2026
description: The wake-word detector from NEO running in your browser — same MFCC front-end, same 33 KB CNN, same threshold. Play a real clip or say it yourself.
---

# "Hola NEO", frame by frame

The wake-word detector from [NEO](/projects/neo/), running here: the same MFCC front-end the ESP32 computes, the same CNN, the same threshold of 0.7618. Play a recording from the dataset, watch the spectrogram fill, or record your own voice.

{% include wakeword-demo.html %}

## What the picture is

1.5 seconds of 16 kHz audio, cut into 148 frames of 25 ms every 10 ms. Each frame goes through a Hann window, a 512-point FFT, a 40-band mel filterbank, a log and a DCT — that is the 148 × 40 matrix you see filling from left to right while the audio plays. Before the model sees it, two normalisations are applied: `c0` becomes relative to the loudest frame (floor −40, so a quiet recording is not a different word), and `c1..` lose their mean over the frames that contain audio (CMN, which cancels the colouration of the room and the distance to the mic).

Then three convolution blocks (8, 16, 32 filters), global average pooling, two dense layers and a softmax over three classes: **hola neo**, **other words**, **silence**.

## Why it will probably say no to your voice

The model was trained on **two speakers**. On voices outside that set the true-positive rate drops to **71–77 %** — and this demo shows you the score, not a friendly answer, so a "no" is the measurement, not a bug.

If you are one of the two people who recorded the 302 clips in the set, you will see it spike above 0.99. Everybody else is a test subject, and the honest result is on screen.

The audio never leaves the tab: it is decoded, windowed and classified in JavaScript, and there is no upload anywhere in this page.

## Same numbers as the chip

| | Value |
|---|---|
| MFCC | 148 × 40 frames, 25 ms / 10 ms hop, 512-point FFT, 40 mel bands |
| Model | 3 conv (3×3, 8/16/32) + GAP + 2 dense, 7.0 k parameters, 28 KB of float32 weights (33 KB `.tflite`) |
| Threshold | 0.7618 |
| JS vs the TFLite reference | max \|Δ score\| **4.4 × 10⁻⁷** on the six clips |
| JS vs the training front-end | max \|Δ feature\| **5.7 × 10⁻⁶** |
| Time | ~9 ms MFCC + ~9 ms inference per clip, in one tab |

The weights are the `modelo_float.tflite` the firmware was quantised from; the ESP32 runs its int8 version in 16 KB. Both are checked against each other in [`tools/test_wakeword_demo.mjs`](https://github.com/techmiguel/techmiguel.github.io/blob/main/tools/test_wakeword_demo.mjs) before anything here is published.

---

Next experiment: [how long NEO lasts on a pack](/lab/autonomy/) — the measured current of every state, turned into days.
