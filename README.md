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

## Gesture demo (browser inference)

`/projects/gesture-recognition/` replays held-out IMU windows through the real model, in plain JS — no TensorFlow.js, no CDN.

| Piece | File |
|---|---|
| Weights + replay data | `assets/demo/gesture/{model.json,weights.bin,replay.json,replay.bin}` |
| Forward pass (~120 lines) | `assets/js/gesture-model.js` |
| UI | `assets/js/gesture-demo.js`, `_includes/gesture-demo.html`, CSS block in `style.css` |
| Exporter | `tools/export_gesture_demo.py` |
| Parity test | `tools/test_gesture_demo.mjs` |

Regenerate the assets after retraining (reads the `.keras`, the CSVs and `norm_params.npz` from `../gesture_recognition/server_python_capture_data`):

```sh
python tools/export_gesture_demo.py     # needs tensorflow + scikit-learn
node tools/test_gesture_demo.mjs        # JS vs Keras: max |Δp| ~5e-7, 38/40 windows
```

The exporter fails loudly if the numpy reference doesn't reproduce Keras, so a wrong label order or a changed split can't slip through. Class order is alphabetical (`abajo, arriba, derecha, izquierda, reposo`) because that is what `LabelEncoder` and the firmware use; `displayOrder` in `model.json` is the human order.

## Custom domain (later)

1. Add a `CNAME` file at the root with the domain (e.g. `miguel.dev`).
2. Set `url:` in `_config.yml` to `https://miguel.dev`.
3. DNS: apex `A` records → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`; `www` `CNAME` → `techmiguel.github.io`.
4. Settings → Pages → *Enforce HTTPS*.
