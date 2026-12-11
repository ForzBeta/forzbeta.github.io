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

## Custom domain (later)

1. Add a `CNAME` file at the root with the domain (e.g. `miguel.dev`).
2. Set `url:` in `_config.yml` to `https://miguel.dev`.
3. DNS: apex `A` records → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`; `www` `CNAME` → `techmiguel.github.io`.
4. Settings → Pages → *Enforce HTTPS*.
