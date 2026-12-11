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

## The four states

Every requirement carries a **source** (datasheet, fab capability, standard, design intent), a **verification method** and an acceptance criterion, and ends in exactly one state:

| VERIFIED | FAILED | NOT_VERIFIABLE | NOT_RUN |
|---|---|---|---|
| checked, no defect | a real defect | missing input or partial coverage | nothing checked it |

Nothing is VERIFIED by default. Three gates (`dev`, `fab`, `release`) decide from those states, so a requirement nobody implemented blocks the release instead of quietly disappearing.

```
$ kicad-verify full rele-esp12f
Requirements: 41 applicable  VERIFIED 26  FAILED 5  NOT_VERIFIABLE 0  NOT_RUN 10
  FAIL CIR-POL-001: 1 polarity error
       - D2 (LED relay): anode resolves to GND — reversed, it will never light
Gate fab: BLOCKED by 4
```

## Inside

| Piece | What it is |
|---|---|
| Requirement registry | 40 base requirements, 32 verifier ids across 7 layers (kicad, board, circuit, fab, assertion, review, sign-off) |
| Parsers | Hand-written 62-line S-expression parser; board, isolation and DFM checks read `.kicad_pcb` directly |
| Netlist | `kicad-cli sch export netlist` cached per schematic hash |
| ERC/DRC | `kicad-cli` JSON output, mapped into the same states |
| Outputs | `verify_report.json`, Markdown report, JUnit, in-toto attestation, release manifest |
| Tests | 87 test functions — 57 framework, 24 unit, 6 integration |
| Size | 6,249 lines across 32 package files; `verify --fast` in ~4 s |

## Decisions with a cost

**Reimplement parity instead of calling `kicad-cli`.** The built-in `--schematic-parity` hangs for over ten minutes on KiCad 10.0.5 with growing memory. The cost is a value-equivalence engine of my own that has to keep up with KiCad's file format.

**No third-party KiCad parser.** A 62-line S-expression parser and version handling in code — which is how the KiCad 10 `(net "GND")` versus ≤ 9 numeric-id difference became a 0.6.0 bug fix instead of an upstream issue.

**An external engine is pinned and demoted.** kicad-happy is pinned to `v2.3.1` and eight of its rules were reduced to warnings after false positives. If the engine is absent the result is NOT_VERIFIABLE, never PASS.

**An agent's PASS has to quote the file.** A reviewer submission without a verbatim quote from the project files becomes NOT_VERIFIABLE, and the code re-checks every quote. An agent cannot claim a check it did not perform.

## Coverage — what it does not do

- **No proof of function.** VERIFIED means "no defect of this kind, within this coverage".
- One board per run; multi-sheet and 4-layer boards are untested.
- Built-in JLCPCB and OSH Park profiles ship marked `confirmed: false`.
- `ISO-SEP-001` ships with no normative distances: creepage around slots, arcs as 16 segments and custom pads as bounding boxes are known approximations.
- Seeded bank: **2 of 23** defects are missed, and both are named in `docs/RESULTS.md`.
- Checks and the human reviewer share blind spots by construction — documented, not solved.

## Why it exists

Because of boards like the NEO hub: 38 DRC errors, 77 warnings and 145 unconnected items on a carrier that looked finished. A tool that answers "I could not check this" is more useful than one that says "0 errors".

> No tool can prove a board works. VERIFIED means "no defect of this kind, within this coverage".
