"""Photoreal tape-reel disc for the About section.

  python -I scripts/build_reel.py

Three layers:
  public/about/reel.webp        the disc itself (rotates): wound tape pancake with
                                multi-scale pack bands, pack lines, fine grain, dust,
                                and a machined aluminium hub with six holes;
  public/about/reel-spec.webp   fixed light (color-dodge): anisotropic highlights. The
                                grooves are concentric, so a light layer that carries the
                                groove pattern stays registered while the disc turns, and
                                the highlight streaks across real rings instead of a smear;
  public/about/reel-shade.webp  fixed shade (multiply): fall-off away from the light,
                                ambient occlusion and the hub's cast shadow.
Also writes a composite preview to scripts/.reel-preview.png.
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "about"
S = 2048  # worked at this size
WEB = 1440  # saved at this size: covers the largest reel on screen and decodes without a hitch
R = S / 2
HUB = 0.215
GAP = 0.232

yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
dx, dy = xx - R + 0.5, yy - R + 0.5
r = np.sqrt(dx * dx + dy * dy)
th = np.arctan2(dy, dx)
rn = r / R
disc = np.clip((0.985 * R - r) + 0.5, 0, 1)
on_hub = rn < HUB
on_tape = rn >= GAP

# ---------------- 1-D radial profiles ----------------
FINE = 8
nr = int(R * FINE) + 8
ri = np.clip((r * FINE).astype(np.int32), 0, nr - 1)


def smooth1d(a, sigma_px):
    s = max(1e-3, sigma_px * FINE)
    k = np.arange(-int(4 * s) - 1, int(4 * s) + 2)
    k = np.exp(-0.5 * (k / s) ** 2)
    return np.convolve(np.pad(a, len(k), mode="edge"), k / k.sum(), "same")[len(k):-len(k)]


def noise1d(seed, feature_px):
    g = np.random.default_rng(seed)
    return smooth1d(g.standard_normal(nr), feature_px) * np.sqrt(feature_px * FINE)


def bands(seed, wmin, wmax, lo, hi, blur):
    """piecewise-constant levels: layers wound at different tension"""
    g = np.random.default_rng(seed)
    out = np.empty(nr)
    x = 0.0
    while x < nr:
        w = g.uniform(wmin, wmax) * FINE
        out[int(x):int(x + w)] = g.uniform(lo, hi)
        x += w
    return smooth1d(out, blur)


def norm(a):
    a = a - a.min()
    return a / (a.max() + 1e-9)


grain = norm(smooth1d(np.random.default_rng(11).random(nr), 0.45))  # per-groove
grain2 = norm(smooth1d(np.random.default_rng(12).random(nr), 0.8))
mid = norm(noise1d(13, 6))
broad = norm(noise1d(14, 60))
packA = bands(21, 3, 26, 0, 1, 0.6)  # albedo bands
packB = bands(22, 2, 34, 0, 1, 0.5) ** 1.6  # gloss bands, high contrast
packB = 0.55 * packB + 0.45 * norm(smooth1d(packA, 2))
lines = np.zeros(nr)  # dark pack lines / bright proud layers
g = np.random.default_rng(31)
rr = np.arange(nr) / FINE / R
for c in g.uniform(0.26, 0.96, 26):
    lines += g.choice([-1, 1], p=[0.6, 0.4]) * g.uniform(0.3, 1) * np.exp(-((rr - c) / 0.0011) ** 2)

# ---------------- albedo (rotates) ----------------
lvl = (0.78 + 0.22 * packA + 0.16 * (grain - 0.5) + 0.12 * (mid - 0.5) + 0.12 * (broad - 0.5) + 0.22 * lines)[ri]
ang = sum(np.cos(k * th + p) * a for k, p, a in [(1, 0.3, 0.03), (2, 1.7, 0.02), (3, 4.1, 0.012), (7, 2.2, 0.006)])
lvl = lvl * (1 + ang * (0.3 + 0.7 * rn))
tape = lvl[..., None] * np.array([0.112, 0.078, 0.058])
tape += (np.exp(-((rn - 0.978) / 0.0032) ** 2))[..., None] * np.array([0.3, 0.22, 0.16])  # cut edge

rng = np.random.default_rng(7)
dust = np.zeros((S, S), np.float32)
for x, y in rng.integers(0, S, size=(1600, 2)):
    d = np.hypot(x - R, y - R) / R
    if GAP + 0.01 < d < 0.97:
        s = rng.uniform(0.2, 0.9)
        dust[y, x] += s
        if rng.random() < 0.35 and x + 1 < S:
            dust[y, x + 1] += s * 0.5
for _ in range(10):  # fibres
    x0, y0 = rng.uniform(0.3 * R, 1.7 * R, 2)
    a = rng.uniform(0, np.pi)
    t = np.linspace(0, rng.uniform(8, 30), 60)
    xs = (x0 + t * np.cos(a + 0.03 * t)).astype(int)
    ys = (y0 + t * np.sin(a + 0.03 * t)).astype(int)
    dust[np.clip(ys, 0, S - 1), np.clip(xs, 0, S - 1)] += 0.35
for _ in range(22):  # hairline scratches along the wind
    rc = rng.uniform(0.28, 0.96) * R
    a0 = rng.uniform(-np.pi, np.pi)
    span = rng.uniform(0.04, 0.5)
    t = np.linspace(a0, a0 + span, int(rc * span * 2))
    xs = (R + rc * np.cos(t)).astype(int)
    ys = (R + rc * np.sin(t)).astype(int)
    dust[np.clip(ys, 0, S - 1), np.clip(xs, 0, S - 1)] += rng.uniform(0.1, 0.28)
tape += dust[..., None] * np.array([0.42, 0.38, 0.34])
# a couple of soft haze smudges (handling marks)
for _ in range(4):
    cx, cy = rng.uniform(0.35 * R, 1.65 * R, 2)
    if np.hypot(cx - R, cy - R) / R < 0.35:
        continue
    sm = np.exp(-(((xx - cx) / rng.uniform(40, 90)) ** 2 + ((yy - cy) / rng.uniform(30, 70)) ** 2))
    tape += sm[..., None] * np.array([0.03, 0.026, 0.022])

# hub
lathe = 0.5 + 0.5 * np.cos(r / 2.3 * 2 * np.pi)
lathe2 = norm(smooth1d(np.random.default_rng(41).random(nr), 0.7))[ri]
hv = 0.33 + 0.035 * lathe + 0.05 * lathe2 + 0.03 * norm(noise1d(42, 20))[ri]
hub = hv[..., None] * np.array([1.0, 0.985, 0.95])
holes = np.zeros_like(r, bool)
lip = np.zeros_like(r)
for k in range(6):
    a = k * np.pi / 3 + np.pi / 6
    hx, hy = R + 0.135 * R * np.cos(a), R + 0.135 * R * np.sin(a)
    d = np.hypot(xx - hx, yy - hy) / R
    inside = d < 0.03
    holes |= inside
    lip = np.maximum(lip, np.exp(-((d - 0.031) / 0.0022) ** 2))
    # dark bore, with the inner wall catching a little light on its far side
    face = np.clip(np.cos(np.arctan2(yy - hy, xx - hx) - a), 0, 1)
    wall = np.clip((d - 0.021) / 0.009, 0, 1) ** 2
    v = 0.018 + 0.09 * wall * face
    hub[inside] = v[inside][..., None] * np.array([1, 0.97, 0.92])
hub += lip[..., None] * 0.22
hub += (np.exp(-((rn - 0.075) / 0.004) ** 2))[..., None] * 0.14  # collar
hub -= (np.exp(-((rn - 0.083) / 0.004) ** 2))[..., None] * 0.12  # collar step shadow
hole = rn < 0.036
for a in (0, 2 * np.pi / 3, 4 * np.pi / 3):
    da = np.angle(np.exp(1j * (th - a)))
    hole |= (rn < 0.046) & (np.abs(da) < 0.16)
hub[hole] = np.array([0.01, 0.008, 0.008])
hub += (np.exp(-((rn - 0.036) / 0.0028) ** 2))[..., None] * 0.2
hub += (np.exp(-((rn - HUB + 0.004) / 0.003) ** 2))[..., None] * 0.22

col = np.where(on_hub[..., None], hub, tape)
gap = (rn >= HUB) & (rn < GAP)
col[gap] = np.array([0.014, 0.011, 0.01])
albedo = np.clip(col, 0, 1)

# ---------------- fixed lighting ----------------
KEY = np.deg2rad(-42)  # warm key light, upper right
FILL = np.deg2rad(12)  # orange stage light, right


def lobe(phi, w0, rmin=0.25):
    dth = np.angle(np.exp(1j * (th - phi)))
    dth2 = np.angle(np.exp(1j * (th - phi - np.pi)))
    w = w0 * (rmin / np.maximum(rn, rmin)) ** 0.55
    near = np.exp(-(dth / w) ** 2) + 0.28 * np.exp(-(dth / (3.2 * w)) ** 2)
    far = 0.45 * np.exp(-(dth2 / w) ** 2) + 0.12 * np.exp(-(dth2 / (3.2 * w)) ** 2)
    return near + far


gloss = (0.38 + 0.62 * packB * (0.55 + 0.45 * grain2) + 0.35 * np.clip(lines, 0, 1))[ri]
fine = (0.75 + 0.25 * grain)[ri]
key = lobe(KEY, 0.2) * gloss * fine
soft = lobe(KEY, 0.55) * (0.5 + 0.5 * gloss)  # broad sheen around the streak
fill = lobe(FILL, 0.13) * gloss * fine
# along the lobe, the sheen brightens toward the outside of the pack
radial = 0.55 + 0.45 * np.clip((rn - GAP) / (0.97 - GAP), 0, 1)
s_tape = (1.3 * key * radial + 0.3 * soft * radial)[..., None] * np.array([1.0, 0.96, 0.92])
s_tape += (0.24 * np.clip(key * radial, 0, 1) ** 2)[..., None]  # white-hot core + (0.75 * fill * radial)[..., None] * np.array([1.0, 0.55, 0.3])
s_tape += 0.1 * gloss[..., None] * np.array([1, 0.92, 0.85])  # sky
cosk = np.cos(th - KEY)
s_tape += (np.exp(-((rn - 0.978) / 0.006) ** 2) * np.clip(cosk, 0, 1) ** 2 * 0.6)[..., None]  # lit cut edge

hl = 0.5 + 0.5 * np.cos(r / 2.3 * 2 * np.pi)
hkey = lobe(KEY, 0.3, rmin=0.3) * (0.6 + 0.4 * hl) * (0.8 + 0.2 * lathe2)
s_hub = (0.78 * hkey)[..., None] * np.array([1, 0.97, 0.93]) + 0.05
s_hub += (np.exp(-((rn - HUB + 0.006) / 0.004) ** 2) * np.clip(cosk, 0, 1) * 0.45)[..., None]  # lit hub rim
s_hub += (np.exp(-((rn - 0.072) / 0.004) ** 2) * np.clip(cosk, 0, 1) * 0.35)[..., None]  # lit collar
spec = np.where(on_hub[..., None], s_hub, np.where(on_tape[..., None], s_tape, 0.0))
spec = np.clip(spec, 0, 0.95)

# shade: fall-off away from the key, AO at hub gap + rim, hub cast shadow
away = np.clip(-np.cos(th - KEY), 0, 1)
shade = 1 - 0.42 * (away ** 1.3) * (0.35 + 0.65 * rn)
shade *= 1 - 0.18 * np.clip(1 - rn / 0.6, 0, 1) * away
shade *= 1 - 0.5 * np.exp(-((rn - GAP) / 0.012) ** 2) * on_tape
shade *= 1 - 0.35 * np.clip((rn - 0.94) / 0.045, 0, 1) ** 2
off = 0.012 * R
sx, sy = dx - off * np.cos(KEY + np.pi), dy - off * np.sin(KEY + np.pi)
cast = np.clip((HUB + 0.006 - np.hypot(sx, sy) / R) / 0.008, 0, 1)
shade *= 1 - 0.55 * cast * on_tape
shade *= 1 - 0.25 * (away ** 1.5) * on_hub * (rn / HUB)
shade = np.clip(shade, 0, 1)


def save(rgb, name, alpha=disc):
    img = Image.fromarray((np.dstack([np.clip(rgb, 0, 1), alpha]) * 255).round().astype(np.uint8), "RGBA")
    img.resize((WEB, WEB), Image.LANCZOS).save(
        OUT / name, quality=92, method=6
    )
    print("wrote", (OUT / name).relative_to(ROOT))


OUT.mkdir(parents=True, exist_ok=True)
save(albedo, "reel.webp")
save(spec, "reel-spec.webp")
save(np.repeat(shade[..., None], 3, -1), "reel-shade.webp")

# ---------------- preview: same blend maths as the page ----------------
def preview(angle):
    a = np.asarray(Image.fromarray((np.dstack([albedo, disc]) * 255).astype(np.uint8)).rotate(-angle, Image.BICUBIC)) / 255.0
    base = a[..., :3] * shade[..., None]
    out = np.clip(base / np.maximum(1e-4, 1 - spec), 0, 1)
    bg = np.array([0.03, 0.022, 0.018])
    m = a[..., 3:4]
    return (out * m + bg * (1 - m))


p = np.concatenate([preview(0), preview(37)], 1)
Image.fromarray((p * 255).astype(np.uint8)).resize((1600, 800), Image.LANCZOS).save(ROOT / "scripts" / ".reel-preview.png")
Image.fromarray((preview(0)[200:1000, 1000:1900] * 255).astype(np.uint8)).save(ROOT / "scripts" / ".reel-crop.png")
print("wrote previews")
