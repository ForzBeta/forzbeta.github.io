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

## Custom domain (later)

1. Add a `CNAME` file at the root with the domain (e.g. `miguel.dev`).
2. Set `url:` in `_config.yml` to `https://miguel.dev`.
3. DNS: apex `A` records → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`; `www` `CNAME` → `techmiguel.github.io`.
4. Settings → Pages → *Enforce HTTPS*.
