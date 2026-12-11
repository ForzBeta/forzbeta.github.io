from blog_editor import parse, serialize, slugify

assert slugify("Diseño de PCBs: ¡4 capas!") == "diseno-de-pcbs-4-capas"
assert slugify("¿?") == "post"

meta = {"title": 'Radar "60 GHz": notas', "tags": ["radar", "kicad"], "draft": True}
text = serialize(meta, "Body\n\nwith --- inside\n")
assert parse(text) == (meta, "Body\n\nwith --- inside\n"), parse(text)

assert parse('---\ntitle: Plain\ntags: [a, b]\n---\nx')[0] == {"title": "Plain", "tags": ["a", "b"], "draft": False}
print("ok")
