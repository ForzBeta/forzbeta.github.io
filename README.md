# techmiguel.github.io

Portafolio y blog personal. Jekyll nativo de GitHub Pages: sin build local.

- **Nuevo post:** `_posts/AAAA-MM-DD-titulo.md` con front matter `title:` y `tags:`.
- **Proyectos:** editar `_data/projects.yml`.
- **Estilo:** `assets/css/style.css` (colores en `:root`).

## Publicar

```sh
git init -b main && git add . && git commit -m "init"
gh repo create techmiguel.github.io --public --source . --push
```

Settings → Pages → Source: *Deploy from a branch* → `main` / `(root)`.

## Dominio propio (más adelante)

1. Crear un archivo `CNAME` en la raíz con el dominio (ej. `miguel.dev`).
2. En `_config.yml` cambiar `url:` a `https://miguel.dev`.
3. DNS: registros `A` del apex → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`; `CNAME` de `www` → `techmiguel.github.io`.
4. Settings → Pages → marcar *Enforce HTTPS*.
