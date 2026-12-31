"""The truss light on the artist, and the haze it shines through (About).

  python -I scripts/build_beam.py

public/about/artist-beam.webp  only the light a lamp high on the right adds to
  the figure, on clear, the same size as public/shelf/artist.webp so it lies
  exactly over it with a screen blend. The figure's roundness comes from its
  outline, the folds from the photo's own shading; nothing in the photo changes.
public/about/haze.webp  a seamless tile of smoke.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
fig = np.asarray(Image.open(ROOT / "public/shelf/artist.webp").convert("RGBA")).astype(np.float32) / 255.0
rgb, a = fig[..., :3], fig[..., 3]
h, w = a.shape
PAD = 160


def blur(arr, r):
    """gaussian in floating point, over an empty border so the outline keeps its fall-off"""
    big = np.pad(arr, PAD)
    k = np.exp(-0.5 * (np.arange(-3 * int(r + 1), 3 * int(r + 1) + 1) / r) ** 2)
    k /= k.sum()
    big = np.apply_along_axis(lambda m: np.convolve(m, k, "same"), 0, big)
    big = np.apply_along_axis(lambda m: np.convolve(m, k, "same"), 1, big)
    return big[PAD:-PAD, PAD:-PAD]


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# roundness: the outline, inflated at a few scales. The photo keeps its own folds and skin;
# reading them as relief as well makes skin look embossed
body = sum(blur(a, r) * r * g for r, g in ((6, 0.5), (18, 0.9), (44, 1.5)))
lum = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
gy, gx = np.gradient(body)
n = np.dstack([-gx, -gy, np.full_like(a, 0.55)])
n /= np.linalg.norm(n, axis=2, keepdims=True)

L = np.array([0.80, -0.46, 0.34])
L /= np.linalg.norm(L)
lit = np.clip(n @ L, 0, 1)

yy = np.linspace(0, 1, h)[:, None]
xx = np.linspace(0, 1, w)[None, :]
fall = 1 - 0.45 * smooth(0.35, 1, yy)
key = blur(smooth(0.34, 0.98, lit) * a, 5) * smooth(0.2, 0.8, xx + (0.5 - yy) * 0.14) * fall
rim = smooth(0.62, 0.97, lit) * np.clip((1 - blur(a, 5)) * 2, 0, 1) ** 1.3 * smooth(0.3, 0.6, xx) * (1 - 0.3 * yy)

# the cutout's outline is pulled to near-black for the dark stage; on the lit side it takes
# the colour just inside it instead, so no dark line stands between him and the beam
core = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(11))).astype(np.float32) / 255.0
near = np.maximum(blur(core, 4), 1e-3)
inner = np.dstack([blur(rgb[..., c] * core, 4) / near for c in range(3)])
rgb = rgb * core[..., None] + inner * (1 - core[..., None])

# what the lamp finds: the photo itself, its contrast lifted so cloth reads under hard light
albedo = np.clip(rgb * (0.55 + 0.75 * np.clip(lum / np.maximum(blur(lum * a, 12) / np.maximum(blur(a, 12), 1e-3), 0.04), 0, 1.6)[..., None]), 0, 1)
warm = np.array([1.0, 0.91, 0.76], dtype=np.float32)
light = albedo * warm * (key * 1.15)[..., None] + (0.12 + 0.5 * smooth(0.2, 0.02, yy)[..., None] * np.clip(lum * 5, 0, 1)[..., None] + albedo * 0.8) * warm * rim[..., None]
light = np.clip(light, 0, 1) * a[..., None]
out = ROOT / "public/about/artist-beam.webp"
# clear where no light falls: the layer sits in a group of its own, over nothing but the figure
amount = light.max(axis=2)
colour = light / np.maximum(amount, 1e-3)[..., None]
Image.fromarray((np.dstack([colour, amount]) * 255).round().astype(np.uint8), "RGBA").save(out, quality=90, method=6)

# smoke: noise shaped in frequency, so the tile meets itself on every side
N = 512
rng = np.random.default_rng(7)
f = np.hypot(np.fft.fftfreq(N)[:, None] * N * 1.5, np.fft.fftfreq(N)[None, :] * N)
spec = np.fft.fft2(rng.standard_normal((N, N))) / np.maximum(f, 1) ** 1.75
spec[0, 0] = 0
smoke = np.real(np.fft.ifft2(spec))
smoke = np.clip(0.5 + smoke / smoke.std() * 0.24, 0, 1)
tile = np.dstack([np.full((N, N), 255), np.full((N, N), 236), np.full((N, N), 210), smoke**1.5 * 255]).astype(np.uint8)
Image.fromarray(tile, "RGBA").save(ROOT / "public/about/haze.webp", quality=70, method=6)
for f in ("artist-beam", "haze"):
    print(f, (ROOT / f"public/about/{f}.webp").stat().st_size // 1024, "kB")
