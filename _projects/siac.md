---
title: SIAC
repo: siac-environmental-monitoring-system
order: 8
related: xport-alarm
year: 2022
description: An environmental information system for citizens built on open hardware. Undergraduate thesis at CUJAE, published in a peer-reviewed journal.
tags: [Arduino, Raspberry Pi, MQTT]
image: https://raw.githubusercontent.com/techmiguel/siac-environmental-monitoring-system/main/docs/diagrams/hardware-block-diagram.png
---

## The problem

Citizens lack real-time environmental information about their surroundings, and commercial weather stations are expensive and proprietary — especially under the resource constraints of Cuba in 2022.

## The system

A two-tier architecture for about **$108** in parts:

- **Sensor node:** Arduino Mega 2560 measuring temperature, humidity, light and rain level, with an LCD, a keypad for configuration and threshold alarms.
- **Processing node:** Raspberry Pi 3B running a Mosquitto MQTT broker and Node-RED dashboards.
- **Link:** ESP-01 Wi-Fi with MQTT.

Every part was chosen against alternatives under real constraints: what was available in Cuba, cost, and pin count. The rain gauge, for example, uses an ultrasonic sensor so nothing touches the water.

## Results

72 hours of continuous operation, ~4,300 packets transmitted, no failures. The firmware uses 10 % of flash and 20 % of SRAM.

## Honest limits

The sensors were never calibrated against reference instruments, light is measured in 4 qualitative levels, and the rain gauge is a proof of concept. It's an educational prototype, not a weather station.

## Publication

González Muñoz, M. Á., & Cabrera Sarmiento, A. J. (2022). *Diseño e implementación de una maqueta de un sistema de información ambiental al ciudadano.* Revista Cubana de Transformación Digital, 3(3), 4–17. [Read it](https://portal.amelica.org/ameli/journal/389/3893627007/).
