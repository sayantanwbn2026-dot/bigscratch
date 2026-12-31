"""Artist cutout for the tape shelf.

  python -I scripts/build_artist.py [assets-src/artist.webp]

Crops the transparent cutout to its figure, then lights it for the shelf's
dark, orange-lit stage:
  - a thin dark edge (the cutout's light halo pulled to near-black);
  - the legs and shoes sink gently into shadow towards the floor;
  - transparent pixels carry black, so scaled edges stay dark.
Writes public/shelf/artist.webp and prints where the feet are, as fractions of
the image, for the contact shadow.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
src = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "assets-src" / "artist.webp"
out = ROOT / "public" / "shelf" / "artist.webp"

im = Image.open(src).convert("RGBA")
a0 = np.asarray(im)[..., 3]
ys, xs = np.where(a0 > 8)
pad = 6
box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(im.width, xs.max() + pad + 1), min(im.height, ys.max() + 1))
im = im.crop(box)
px = np.asarray(im).astype(np.float32) / 255.0
rgb, a = px[..., :3], px[..., 3]
h, w = a.shape


def shift(arr, dx=0, dy=0):
    outa = np.zeros_like(arr)
    ys0, ys1 = max(0, dy), h + min(0, dy)
    xs0, xs1 = max(0, dx), w + min(0, dx)
    outa[ys0:ys1, xs0:xs1] = arr[ys0 - dy:ys1 - dy, xs0 - dx:xs1 - dx]
    return outa


def blur(arr, r):
    img = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
    return np.asarray(img.filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255.0


yy = np.linspace(0, 1, h)[:, None]
xx = np.linspace(0, 1, w)[None, :]
smooth = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))

# shading: legs/shoes fall into the floor's shadow, the right side turns slightly from the key
shade = 1 - 0.2 * smooth(0.5, 1.0, yy) - 0.07 * smooth(0.45, 1.0, xx)
rgb = rgb * shade[..., None]
# a touch less saturated and a little warmer, to sit in the stage's light
lum = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
rgb = lum[..., None] + (rgb - lum[..., None]) * 0.9
rgb = rgb * np.array([1.0, 0.97, 0.92], dtype=np.float32)

# dark edge: the cutout's outermost pixels carry a light halo from the original
# backdrop; pull a thin inner band to near-black so the outline reads dark
# against the stage, never as a white stroke
mask = Image.fromarray((a * 255).astype(np.uint8))
eroded = np.asarray(mask.filter(ImageFilter.MinFilter(5))).astype(np.float32) / 255.0
edge = blur(np.clip(a - eroded, 0, 1), 1.0)
edge = np.clip(edge * 1.6, 0, 1)
rgb = rgb * (1 - 0.9 * edge[..., None]) + np.array([0.03, 0.02, 0.015], dtype=np.float32) * 0.9 * edge[..., None]

# transparent pixels carry black, so resampled edges darken rather than glow
rgb = np.where(a[..., None] > 0.02, rgb, 0.0)

out.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray((np.dstack([np.clip(rgb, 0, 1), a]) * 255).round().astype(np.uint8), "RGBA").save(out, quality=92, method=6)

# feet: the lowest 3% of the figure
fy, fx = np.where(a > 0.5)
low = fy > fy.max() - h * 0.03
print(f"wrote {out.relative_to(ROOT)} {w}x{h} aspect={w / h:.4f}")
print(f"feet x {fx[low].min() / w:.3f}..{fx[low].max() / w:.3f}  bottom y {fy.max() / h:.4f}")
