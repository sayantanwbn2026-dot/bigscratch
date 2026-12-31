"""The truss light on the artist (About), and the baked shadows under every artist.

  python -I scripts/build_beam.py        (run build_artist.py first)

One lamp hangs off screen, up and to the right. Everything here agrees on where it is:
  public/about/artist-dim.webp   the cutout before the lamp comes up
  public/about/artist-lit.webp   the cutout with the lamp at full: a hot edge down the right, the front in shade
  public/about/beam.webp         the shaft in the haze and the pool it leaves on the floor
  public/about/artist-shade.webp shadow thrown to the left, away from the lamp
  public/shelf/artist-shade.webp shadow thrown to the right (the shelf's light is front-left)

Lengths are in artist heights: x from the middle of the figure, y from the top of the head, down.
The boxes below are repeated in shelf.css (.artist-shade) and about.css (.beam).
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

PUB = Path(__file__).resolve().parent.parent / "public"
rng = np.random.default_rng(7)

im = Image.open(PUB / "shelf/artist.webp").convert("RGBA")
W, H = im.size
px = np.asarray(im).astype(np.float32) / 255
rgb, a = px[..., :3], px[..., 3]
smooth = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0, 1))


def blur(arr, r):
    pad = int(r * 3) + 2
    img = Image.fromarray((np.clip(np.pad(arr, pad), 0, 1) * 255).astype(np.uint8))
    return np.asarray(img.filter(ImageFilter.GaussianBlur(r))).astype(np.float32)[pad:-pad, pad:-pad] / 255


def save(path, colour, alpha, **kw):
    out = np.dstack([np.broadcast_to(np.clip(colour, 0, 1), alpha.shape + (3,)), np.clip(alpha, 0, 1)])
    out = out * 255 + (rng.random(out.shape) - 0.5) * (np.array([0, 0, 0, 1.0]) if kw.pop("dither", False) else 0)
    Image.fromarray(np.clip(out.round(), 0, 255).astype(np.uint8), "RGBA").save(path, method=6, **kw)
    print(path.relative_to(PUB), Image.open(path).size, path.stat().st_size // 1024, "KB")


# ---------------------------------------------------------------- the artist, relit
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32) / H
xc = xx - W / H / 2
lum = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
# how round each part is: a height map from the silhouette at three widths, plus the cloth's own folds
height = 0.5 * blur(a, 46) + 0.32 * blur(a, 20) + 0.18 * blur(a, 8)
fold = blur(lum, 5)
gy, gx = np.gradient(height * 60 + fold * 7)
facing = (-gx * 0.86 - gy * 0.5) / np.sqrt(gx**2 + gy**2 + 0.35)  # towards the lamp: right, and up
key = smooth(-0.15, 0.95, facing) * (0.55 + 0.45 * smooth(-0.06, 0.16, xc))
key *= 1 - 0.45 * smooth(0.55, 1.0, yy)  # weaker by the floor
# the outline on the lamp's side, where light skims past the edge
off = lambda d: np.roll(np.roll(blur(a, 2.2), -int(d * 0.86), 1), int(d * 0.5), 0)
rim = np.clip(a - off(9), 0, 1) * 0.75 + np.clip(a - off(20), 0, 1) * 0.35
rim = blur(rim, 1.2) * a * (1 - 0.5 * smooth(0.5, 1.0, yy))
# the site's orange (#ff4b12), a little lighter where it is strongest
ORANGE, HOT = np.array([1.0, 0.294, 0.07], np.float32), np.array([1.0, 0.38, 0.11], np.float32)
clear = lambda c: np.where(a[..., None] > 0.02, c, 0)
# before the lamp comes up: only the room's low light. The lit version adds to this, so
# fading from one to the other can only get brighter
dim = rgb * (0.36 + 0.12 * smooth(0.3, 0.12, yy) + 0.06 * smooth(-0.12, 0.1, xc))[..., None]
save(PUB / "about/artist-dim.webp", clear(dim), a, quality=88)
lit = dim * 1.12 + rgb * key[..., None] * HOT * 3.0
lit += (key * 0.1 * a)[..., None] * ORANGE  # dark cloth and hair still catch the colour
lit += (rim * (0.75 + 1.0 * np.sqrt(np.clip(lum, 0, 1))))[..., None] * HOT
top = lit.max(-1, keepdims=True)  # roll off by the strongest channel, so bright orange stays orange, not yellow
lit *= np.where(top > 0.7, 0.7 + (1 - np.exp(-(top - 0.7) / 0.3)) * 0.3, top) / np.maximum(top, 1e-4)
save(PUB / "about/artist-lit.webp", clear(lit), a, quality=90)

# ---------------------------------------------------------------- the beam
X0, X1, Y0, Y1, S = -0.75, 0.75, -0.75, 1.12, 620
bw, bh = round((X1 - X0) * S), round((Y1 - Y0) * S)
by, bx = np.mgrid[0:bh, 0:bw].astype(np.float32)
bx, by = X0 + bx / S, Y0 + by / S
LAMP, FOOT, SPREAD = (0.4, -0.74), (0.05, 0.992), 0.31
t = (by - LAMP[1]) / (FOOT[1] - LAMP[1])  # 0 at the lamp, 1 on the floor
axis = LAMP[0] + (FOOT[0] - LAMP[0]) * t
u = (bx - axis) / (0.018 + SPREAD * np.maximum(t, 0))  # -1..1 across the shaft
body = smooth(1.06, 0.72, np.abs(u)) * 0.62 + np.exp(-((u / 0.42) ** 2)) * 0.42
# haze: slow streaks that follow the rays
k = np.linspace(-1.3, 1.3, 512)
streak = sum(np.sin(k * f + p) * g for f, p, g in ((7, 0.4, 0.5), (15, 2.1, 0.3), (29, 4.0, 0.2)))
body *= 1 + 0.16 * np.interp(np.clip(u, -1.3, 1.3), k, streak)
shaft = body * (0.95 * np.exp(-0.75 * np.maximum(t, 0)) + 0.04) * smooth(0, 0.05, t)
# it ends on the floor in a curve, not a cut
pr = np.sqrt(((bx - FOOT[0]) / (SPREAD * 1.03)) ** 2 + ((by - FOOT[1]) / 0.058) ** 2)
shaft *= np.where(by > FOOT[1], smooth(1.0, 0.75, pr), 1)
pool = smooth(1.12, 0.35, pr) * 0.62 + np.exp(-((pr / 2.0) ** 2)) * 0.22
edge = smooth(X1, X1 - 0.12, bx) * smooth(X0, X0 + 0.12, bx) * smooth(Y1, Y1 - 0.05, by)
alpha = (1 - (1 - shaft) * (1 - pool)) * edge
mix = np.clip(np.abs(u), 0, 1)[..., None] ** 1.5 * 0.75
save(PUB / "about/beam.webp", HOT * (1 - mix) + ORANGE * mix, alpha, dither=True, quality=80, alpha_quality=90)

# ---------------------------------------------------------------- shadows: one laid along the floor, one close behind
SX0, SX1, SY0, SY1, K = -1.0, 1.0, -0.07, 1.05, 420
sw, sh = round((SX1 - SX0) * K), round((SY1 - SY0) * K)
sy, sx = np.mgrid[0:sh, 0:sw].astype(np.float32)
sx, sy = SX0 + sx / K, SY0 + sy / K


def silhouette(x, y):
    ix, iy = ((x + W / H / 2) * H).astype(int), (y * H).astype(int)
    ok = (ix >= 0) & (ix < W) & (iy >= 0) & (iy < H)
    return np.where(ok, a[np.clip(iy, 0, H - 1), np.clip(ix, 0, W - 1)], 0)


for folder, lean, dark in (("shelf", 0.78, 0.62), ("about", -0.7, 0.78)):
    up = (0.996 - sy) / 0.2  # height on the figure that falls here
    cast = silhouette(sx - lean * up, 0.996 - up) * (up >= 0)
    cast = blur(cast, 0.0075 * K) * np.interp(up, [0, 0.1, 0.55, 1], [1, 1, 0.55, 0]) * dark
    near = blur(silhouette(sx, sy), 0.0163 * K) * 0.35
    save(PUB / folder / "artist-shade.webp", np.array([0, 0, 0]), 1 - (1 - cast) * (1 - near), quality=60, alpha_quality=80)
