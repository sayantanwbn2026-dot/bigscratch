"""Gallery pictures for the drum: every photo in assets-src/gallery becomes public/gallery/<name>.webp,
cropped to the drum's 2:3 frames.

  python scripts/build_gallery.py

Then list them, in order, in src/components/gallery/pictures.ts.
"""
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public/gallery"
SIZE = (1000, 1500)
OUT.mkdir(parents=True, exist_ok=True)
for f in sorted((ROOT / "assets-src/gallery").iterdir()):
    im = ImageOps.exif_transpose(Image.open(f)).convert("RGB")
    w = min(SIZE[0], round(min(im.width, im.height * 2 / 3)))  # never enlarge
    # heads sit high in portraits: keep more of the top than the bottom
    im = ImageOps.fit(im, (w, round(w * 1.5)), Image.LANCZOS, centering=(0.5, 0.22))
    im.save(OUT / f"{f.stem}.webp", quality=84, method=6)
    print(f.stem, im.size, f"{(OUT / f'{f.stem}.webp').stat().st_size // 1024} KB")
