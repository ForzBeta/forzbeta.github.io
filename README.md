# techmiguel.github.io

Personal portfolio and blog. Plain Jekyll on GitHub Pages: no local build needed.

- **Posts:** `tools/dist/BlogEditor.exe`, or by hand in `_posts/YYYY-MM-DD-title.md`.
- **Projects:** one file per project in `_projects/` (front matter: `title`, `repo`, `order`, `year`, `summary`, `tags`, optional `cover`). Page at `/projects/<file-name>/`.
- **Style:** `assets/css/style.css` (colors in `:root`).

## Blog editor

```sh
cd tools
python test_blog_editor.py
python -m PyInstaller --onefile --windowed --name BlogEditor --distpath dist --workpath build --specpath build blog_editor.py
```

First run asks for this folder (saved in `%APPDATA%\techmiguel-blog-editor.json`). *Publish* = save + `git commit` + `pull --rebase` + `push`, using your existing git credentials. Images are copied to `assets/img/posts/`.

## Gesture demo (built, not published)

A browser inference demo for `gesture-recognition` was built and pulled back off the site: the dataset was captured with the IMU in one fixed orientation, so the model does not generalise to another mount. Recover it from commit `5249b7e` if the data is ever re-collected with rotation coverage.

What is left in the repo is the offline path, which stays excluded from the Jekyll build:

| Piece | File |
|---|---|
| Exporter (weights + replay windows) | `tools/export_gesture_demo.py` |
| JS/Keras parity test | `tools/test_gesture_demo.mjs` |

```sh
python tools/export_gesture_demo.py     # needs tensorflow + scikit-learn
node tools/test_gesture_demo.mjs        # max |Δp| ~5e-7 against Keras
```

The exporter fails loudly if the numpy reference does not reproduce Keras, which is how a wrong label order gets caught: `LabelEncoder` sorts classes alphabetically (`abajo, arriba, derecha, izquierda, reposo`), and the firmware uses that same order.

## Lab

Interactive experiments under `/lab/`, each one built on measured data rather than on a mock-up.

### Wake word in the browser (`/lab/wakeword/`)

NEO's wake-word detector client-side: MFCC 148×40 with the firmware's own filterbank, c0/CMN normalisation, and the float32 CNN — no TensorFlow.js, no CDN. It replays real dataset clips and can record 1.5 s from the microphone; nothing is uploaded.

| Piece | File |
|---|---|
| MFCC + WAV parsing | `assets/js/wakeword-mfcc.js` |
| Forward pass (~90 lines) | `assets/js/wakeword-model.js` |
| UI | `assets/js/wakeword-demo.js`, `_includes/wakeword-demo.html` |
| Assets | `assets/wakeword/{model.json,weights.bin,filterbank.bin,reference.json,clips/}` |
| Exporter | `tools/export_wakeword.py` |
| Parity test | `tools/test_wakeword_demo.mjs` |

```sh
python tools/export_wakeword.py     # reads ../neo/firmware, needs tensorflow
node tools/test_wakeword_demo.mjs   # JS vs TFLite: max |Δp| 4e-7, 6/6 clips
```

The exporter takes the weights from `modelo_float.tflite` and the mel/Hann/DCT matrices from `mel_filterbank.h`, so the browser and the ESP32 share the same numbers. It fails if a numpy reference does not reproduce the TFLite interpreter.

### Autonomy (`/lab/autonomy/`)

The per-state currents from `docs/experimento-consumo.md` turned into battery days. Constants live in `assets/js/autonomy-calc.js`; the page labels what is measured (currents, durations, 5 V rail) and what is assumed (0.85 boost efficiency, no full discharge yet).

Lab pages use the `lab` layout (a `post` article inside the default shell) so the content can be written in Markdown.

### LoadPilot rules (`/lab/loadpilot/`)

A simulated day in which LoadPilot's rule engine decides which loads stay on. The engine is a line-by-line port of `lib/core/Rules.cpp`, and the configs come from `lib/core/Templates.h` — but both are *generated*: `tools/export_loadpilot.py` compiles the real `Rules.cpp` with `g++`, runs 810 states through it (including the exact boundaries at 40 %, 60 %, 800 W and the schedule edges) and the JS port has to match every decision.

| Piece | File |
|---|---|
| Rules port | `assets/js/loadpilot-rules.js` |
| Scenario model | `assets/js/loadpilot-sim.js` |
| UI | `assets/js/loadpilot-demo.js`, `_includes/loadpilot-demo.html` |
| Config from the C++ templates | `assets/loadpilot/config.json` |
| Exporter (compiles + runs the C++) | `tools/export_loadpilot.py`, `tools/loadpilot_rules_ref.cpp` |
| Parity test | `node tools/test_loadpilot_rules.mjs` |

```sh
python tools/export_loadpilot.py    # needs g++ and the LoadPilot repo at B:/dev/InversorMaestro
node tools/test_loadpilot_rules.mjs # 810/810 decisions identical to the compiled engine
```

MinGW installed under a path with spaces makes `ld` fail on `default-manifest.o`; the exporter uses `B:\mingw64\bin\g++.exe` when it exists.

## Custom domain (later)

1. Add a `CNAME` file at the root with the domain (e.g. `miguel.dev`).
2. Set `url:` in `_config.yml` to `https://miguel.dev`.
3. DNS: apex `A` records → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`; `www` `CNAME` → `techmiguel.github.io`.
4. Settings → Pages → *Enforce HTTPS*.
