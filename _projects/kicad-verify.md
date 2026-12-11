---
title: kicad-verify
repo: kicad-verify
order: 3
related: smartrele
year: 2026
description: A verification gate for KiCad boards, built for AI agents as well as CLI and CI. It says what is wrong, what it could not check, and why.
tags: [Python, KiCad, CI, AI agents]
---

## The problem

DRC and ERC pass on boards with a reversed LED, a 1.8 V regulator on a 3.3 V rail or Gerbers exported before the last track moved. And an AI agent editing a board needs a verdict it can act on, not a log to interpret.

## How it works

Every requirement has a **source** (datasheet, fab capability, standard, design intent), a **verification method** and ends in one of four states:

| VERIFIED | FAILED | NOT_VERIFIABLE | NOT_RUN |
|---|---|---|---|
| checked, no defect | a real defect | missing input or partial coverage | nothing checked it |

Nothing is VERIFIED by default. Gates (`dev`, `fab`, `release`) decide from those states.

```
kicad-verify [full] rele-esp12f
Requirements: 41 applicable  VERIFIED 26  FAILED 5  NOT_VERIFIABLE 0  NOT_RUN 10
  FAIL CIR-POL-001: 1 polarity error
       - D2 (LED relay): anode resolves to GND — reversed, it will never light
Gate fab: BLOCKED by 4
```

## Built for agents

- **Machine-readable verdicts:** exit code + JSON report with the input each requirement still needs.
- **No silent passes:** a check that can't decide says so, and names what's missing.
- **Evidence the agent can't invent:** the independent reviewer must quote the project files, and code re-checks every quote.
- **`verify --fast` in ~4 s**, so it runs after every edit. Claude Code hooks included.

## Results

Defects seeded into a board that was actually fabricated ([SmartRele](/projects/smartrele/)): **21 of 23 block the fab gate**, and the unmodified board passes. Tested on ten public KiCad 8–10 boards; every false alarm became a regression test.

> No tool can prove a board works. VERIFIED means "no defect of this kind, within this coverage".
