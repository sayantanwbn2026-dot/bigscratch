"""Handling marks on the cassette's clear plastic.

  python -I scripts/build_wear.py

public/models/cassette/wear.webp  how blurred the plastic's reflections are at each point
  (black = mirror clear): hairline scratches, wiped smears, two partial fingerprints and dust.
  They only show where light slides across the surface, as on a real tape.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
W, H, SS = 1536, 935, 2
rng = np.random.default_rng(7)


def noise(cells, blur):
    small = Image.fromarray((rng.random((max(2, cells * H // W), cells)) * 255).astype(np.uint8))
    return np.asarray(small.resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(blur))).astype(np.float32) / 255


def scratches(count, length, strength, angle=None, spread=3.2):
    im = Image.new("L", (W * SS, H * SS), 0)
    d = ImageDraw.Draw(im)
    for _ in range(count):
        x, y = rng.random() * W * SS, rng.random() * H * SS
        a = (angle if angle is not None else 0) + (rng.random() - 0.5) * spread
        n, bend = 14, (rng.random() - 0.5) * 0.35
        step = length * SS * (0.3 + rng.random()) / n
        pts = [(x, y)]
        for _ in range(n):
            x, y, a = x + np.cos(a) * step, y + np.sin(a) * step, a + bend / n
            pts.append((x, y))
        d.line(pts, fill=int(255 * strength * (0.35 + 0.65 * rng.random())), width=1 if rng.random() < 0.8 else 2)
    return np.asarray(im.resize((W, H), Image.LANCZOS)).astype(np.float32) / 255


def fingerprint(cx, cy, size, turn):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    x, y = (xx - cx) / size, (yy - cy) / size
    x, y = x * np.cos(turn) + y * np.sin(turn), -x * np.sin(turn) + y * np.cos(turn)
    r = np.hypot(x * 1.35, y + 0.25 * x * x)
    ridges = 0.5 + 0.5 * np.sin(r * 88 + 3.4 * r * np.sin(2 * np.arctan2(y, x) + 0.6) + 9 * noise(12, 8))
    inside = np.clip((1 - np.hypot(x * 1.5, y)) * 2.4, 0, 1)
    return np.clip(ridges * 1.5 - 0.35, 0, 1) * inside * np.clip(noise(16, 5) * 2.2 - 0.5, 0, 1)


smear = np.clip((noise(7, 20) * 0.6 + noise(22, 8) * 0.4 - 0.42) * 2.4, 0, 1)
wipe = np.asarray(Image.fromarray((noise(90, 1) * 255).astype(np.uint8)).resize((W, 40)).resize((W * 2, H * 2), Image.BICUBIC).rotate(14).crop((W // 2, H // 2, W // 2 + W, H // 2 + H))).astype(np.float32) / 255
out = 0.045 + 0.15 * smear * (0.55 + 0.45 * wipe)
out += 0.42 * scratches(520, 120, 0.8) + 0.5 * scratches(260, 260, 0.6, angle=0.18, spread=0.5)
out += 0.26 * fingerprint(W * 0.86, H * 0.20, 84, 0.5) + 0.2 * fingerprint(W * 0.10, H * 0.80, 78, -0.7)
dust = np.zeros((H, W), np.float32)
dust[rng.integers(0, H, 900), rng.integers(0, W, 900)] = rng.random(900)
out += np.asarray(Image.fromarray((dust * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))).astype(np.float32) / 255 * 0.9
im = Image.fromarray((np.clip(out, 0, 0.75) * 255).astype(np.uint8))
Image.merge("RGB", (im, im, im)).save(ROOT / "public/models/cassette/wear.webp", quality=82, method=6)
print("wear.webp", (ROOT / "public/models/cassette/wear.webp").stat().st_size // 1024, "KB")
