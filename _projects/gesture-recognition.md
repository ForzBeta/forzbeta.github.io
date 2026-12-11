---
title: Gesture Recognition
repo: gesture-recognition
order: 6
related: neo
year: 2026
description: End-to-end embedded AI — IMU gesture recognition on an ESP32-S3, from data capture and training to on-device inference. 98.5 % test accuracy.
tags: [TinyML, IMU, TFLite Micro, ESP32-S3]
image: https://raw.githubusercontent.com/techmiguel/gesture-recognition/main/server_python_capture_data/training_results.png
---

## What it is

A 5-class directional gesture classifier (up, down, left, right, rest) running fully on an ESP32-S3 with an MPU6050. The whole pipeline is included: capture firmware, labeling server, training script and inference firmware.

```
1. Capture:   MPU6050 100 Hz → ESP32-S3 → WebSocket → labeling server → CSV
2. Train:     CSV → Conv1D ×2 → TFLite float32 → C array
3. Inference: MPU6050 → TFLite Micro on device → prediction @ 1 Hz
```

## Model

Two Conv1D blocks (~110 K parameters) on 1-second windows of 6-axis data. Conv1D because a directional sweep is defined by the *sequence* of accelerations: an MLP throws the time order away, and Conv2D would invent adjacency between unrelated sensor axes.

## Run it

Held-out windows from the test set — raw 6-axis data, 100 samples at 100 Hz — fed through the model in your browser. The weights are the float32 tensors from `gesture_model_float32.tflite`, fetched once; the forward pass is ~120 lines of plain JavaScript. No TensorFlow.js, no CDN, no server.

{% include gesture-demo.html %}

The replay draws 40 of the 201 held-out windows (8 per class). Expect a couple of misses, both inside the *up / down* pair — the same failure mode the model shows in training. In the browser the forward pass takes about 1 ms per window; the device's 1 Hz prediction cadence comes from the one-second window, not from the compute.

## Engineering decisions

- **float32, not int8.** Normalised values are written straight into the input tensor; on a 1001-sample dataset it avoids quantization loss. The cost is a 437 KB model instead of ~110 KB.
- **Tensor arena in PSRAM.** 300 KB doesn't fit in the internal DRAM left after FreeRTOS and Wi-Fi, so it's allocated with `ps_malloc()` and checked immediately.
- **Only the ops the graph needs** are registered — including the hidden ones TFLite Micro needs to lower Conv1D into Conv2D.

## Results

**98.5 %** on 201 held-out samples. All 3 errors are between *up* and *down*; left, right and rest are perfectly separated.
