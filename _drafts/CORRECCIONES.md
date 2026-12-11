# Correcciones — lo publicado vs. lo que dicen los repos

Revisado leyendo cada repo en `B:\embedded_ai_systems` (y `B:\dev\InversorMaestro` para LoadPilot).
Cada línea dice qué afirma la web hoy, qué hay en el repo y dónde está la prueba.

## 1. SmartRele — la página describe una revisión que ya no es la actual

| Publicado | En el repo | Fuente |
|---|---|---|
| "Isolated HLK-PM01 supply" | v3.2 usaba HLK-PM01; **v4.0 usa LNK3206D, no aislada** | `rele-esp12f_v2/rele-esp12f/CHANGELOG.md:70`, `verification/pcb/design_intent.md:6` |
| "66.5 × 49 mm" | v4.0 mide **66.00 × 44.00 mm** (Edge.Cuts) | `rele-esp12f.kicad_pcb` |
| "4 mm entre zonas, mínimo medido 4.35 mm" | v4.0: **2.5 mm mains, 1.2 mm HV→LV, 0.5 mm al borde**, 2.4 mm en pads de terminal | `rele-esp12f.kicad_dru:5,39` |
| Implícito: una sola placa | Hay **tres**: v3.2 aislada, v4.0 no aislada (nunca fabricada), v5.0 con ESP32-C6 + BL0942 (nunca construida) | `docs/v5/requirements_v5.md` |

Consecuencia: la página no puede decir "open hardware, ordered fully assembled" sin aclarar que la v4 no se fabricó y que la v5 no existe en hardware. El borrador reescribe la página como "tres revisiones, tres apuestas".

## 2. NEO — el carrier del hub no está limpio

| Publicado | En el repo | Fuente |
|---|---|---|
| "A compact custom PCB (NEO Lite, 31 × 43 mm) is designed in KiCad and ready for assembly" | NEO Lite: cierto (35 footprints, 180 pads, 82 vías) | `noe-lite/NEO_Lite.kicad_pcb` |
| (nada sobre el hub) | **38 errores DRC, 77 avisos, 145 ítems sin conectar** en el carrier | `neo-hub/hardware/**/neo-hub.drc.json` (2026-10-10) |

Consecuencia: "ready for assembly" vale para Lite y no para el hub. Además `neo/docs/metrics/README.md` habla de 16 MB/N16R8 mientras `CLAUDE.md:21` dice 8 MB verificados con esptool (JEDEC `0x204017`): la fuente buena es la segunda, y conviene que la web no repita la primera.

## 3. Stillpoint — tamaño del modelo y qué está medido

| Publicado | En el repo | Fuente |
|---|---|---|
| "int8 CNN (14.6 KB)" | **15,984 B = 15.6 KB** | `firmware/src/model_data.h:4-5` |
| Métricas de potencia y ciclos presentadas como hechos | Los docs las etiquetan **"Estimated; measured in F2"** | `docs/architecture.md:67`, `docs/hardware.md:181` |
| (nada) | No hay métricas de banco con personas reales; el simulador está marcado como optimista (R1) | `docs/plan.md:43-58` |

Consecuencia: la página puede seguir contando el diseño, pero necesita una tabla "medido vs estimado" y el registro de riesgos. Está en el borrador.

## 4. LoadPilot — el código no está donde el resumen decía

- El repo `Optimo` **no es LoadPilot**: es un optimizador de Windows en C#/WPF (P/Invoke, 263.753 B de exe, UI en español). Proyecto distinto.
- LoadPilot vive en `B:\dev\InversorMaestro` (fuera del workspace). El enlace público `github.com/techmiguel/LoadPilot` del front matter apunta a un repo cuyo código local no está en `embedded_ai_systems`.
- Consecuencia: para tocar LoadPilot hay que abrir `B:\dev\InversorMaestro`, y `Optimo` o se documenta como proyecto propio o no se menciona.

## 5. kicad-verify — una afirmación sin evidencia en el repo

| Publicado | En el repo | Fuente |
|---|---|---|
| "Tested on ten public KiCad 8–10 boards; every false alarm became a regression test" | El banco documentado es el de **23 defectos sembrados, 21 bloquean el gate**; no hay registro de diez placas públicas | `docs/RESULTS.md:7,62-66` |
| (nada) | **2 de 23 defectos se escapan**; perfiles de fab con `confirmed: false` | `docs/RESULTS.md`, `README.md:141-147` |

Consecuencia: o se aporta el registro de las diez placas, o la frase se cambia por la que sí está respaldada.

## 6. Gesture Recognition

- Corregido y publicado (`b71444d`): montaje fijo, sin cobertura de orientación.

## 7. Tester18650 — no estaba en la web

- Página nueva propuesta: el lazo PI nunca llegó a 1 A (195–260 mA medidos, PWM saturado en 255), el log termina a 413 s sin curva de descarga.
- Sirve como sección de fallos: es el mejor ejemplo de "lo que no funcionó" que hay en los repos.
