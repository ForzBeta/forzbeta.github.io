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

## Lab: wake word in the browser

`/lab/wakeword/` runs NEO's wake-word detector client-side: MFCC 148×40 with the firmware's own filterbank, c0/CMN normalisation, and the float32 CNN — no TensorFlow.js, no CDN. It replays real dataset clips and can record 1.5 s from the microphone; nothing is uploaded.

| Piece | File |
|---|---|
| MFCC + WAV parsing | `assets/js/wakeword-mfcc.js` |
| Forward pass (~90 lines) | `assets/js/wakeword-model.js` |
| UI | `assets/js/wakeword-demo.js`, `_includes/wakeword-demo.html`, `_layouts/lab.html` |
| Assets | `assets/wakeword/{model.json,weights.bin,filterbank.bin,reference.json,clips/}` |
| Exporter | `tools/export_wakeword.py` |
| Parity test | `tools/test_wakeword_demo.mjs` |

```sh
python tools/export_wakeword.py     # reads ../neo/firmware, needs tensorflow
node tools/test_wakeword_demo.mjs   # JS vs TFLite: max |Δp| 4e-7, 6/6 clips
```

The exporter takes the weights from `modelo_float.tflite` and the mel/Hann/DCT matrices from `mel_filterbank.h`, so the browser and the ESP32 share the same numbers. It fails if a numpy reference does not reproduce the TFLite interpreter.

Lab pages use the `lab` layout (a `post` article inside the default shell) so the content can be written in Markdown.

## Custom domain (later)

1. Add a `CNAME` file at the root with the domain (e.g. `miguel.dev`).
2. Set `url:` in `_config.yml` to `https://miguel.dev`.
3. DNS: apex `A` records → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`; `www` `CNAME` → `techmiguel.github.io`.
4. Settings → Pages → *Enforce HTTPS*.
