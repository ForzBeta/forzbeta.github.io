"""Generates assets/img/og.png (1200x630), the default social-share image."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
BG, TEXT, MUTED, CYAN, PINK = "#0a0b0e", "#d4d7dd", "#7a808c", "#00e5ff", "#ff2a6d"
F = Path("C:/Windows/Fonts")

img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)
for y in range(0, H, 3):
    d.line([(0, y), (W, y)], fill="#0d0e12")
mono = ImageFont.truetype(str(F / "consola.ttf"), 34)
big = ImageFont.truetype(str(F / "segoeuib.ttf"), 92)
mid = ImageFont.truetype(str(F / "segoeui.ttf"), 34)

d.text((80, 80), "> miguel", font=mono, fill=TEXT)
d.text((80 + d.textlength("> miguel", font=mono), 80), "_", font=mono, fill=PINK)
d.text((80, 200), "Hardware that thinks", font=big, fill=TEXT)
d.text((80, 305), "at the edge", font=big, fill=TEXT)
d.text((80 + d.textlength("at the edge", font=big), 305), ".", font=big, fill=CYAN)
d.text((80, 470), "Embedded systems · Edge AI · Open hardware", font=mid, fill=MUTED)
d.text((80, 535), "techmiguel.github.io", font=mono, fill=CYAN)
d.rectangle([0, H - 6, W, H], fill=CYAN)

out = Path(__file__).parent.parent / "assets" / "img" / "og.png"
out.parent.mkdir(parents=True, exist_ok=True)
img.save(out, optimize=True)
print(out, out.stat().st_size)
