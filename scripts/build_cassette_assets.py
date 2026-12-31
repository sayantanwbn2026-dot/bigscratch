"""Turn the cassette cutout photo into 3D-model assets.

Outputs
  public/models/cassette/face.webp   2x Lanczos face texture, colour-bled under the alpha
  public/models/cassette/bump.jpg    high-passed luminance, used as a relief (bump) map
  public/models/cassette/back.webp   back photo registered onto the front's geometry
  public/models/cassette/back-bump.jpg
  src/assets/cassette-shape.json     silhouette + through-holes traced from the alpha mask

Usage:  python -I scripts/build_cassette_assets.py [front-cutout.webp] [back-on-black.webp]
"""
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_IMG = ROOT / "public" / "models" / "cassette"
OUT_JSON = ROOT / "src" / "assets" / "cassette-shape.json"
ALPHA_CUT = 128  # same threshold the material's alphaTest (0.5) uses


def _box(arr, r, axis):
    pad = [(0, 0)] * arr.ndim
    pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(arr, pad, mode="edge"), axis=axis)
    hi = np.take(c, range(2 * r + 1, c.shape[axis]), axis=axis)
    lo = np.take(c, range(0, c.shape[axis] - 2 * r - 1), axis=axis)
    return (hi - lo) / (2 * r + 1)


def blur_f(arr, radius):
    """Gaussian-ish blur of a float array: three box passes per axis."""
    out = arr.astype(np.float64)
    r = max(1, int(round(radius * 0.8)))
    for _ in range(3):
        out = _box(_box(out, r, 0), r, 1)
    return out


def bleed_colour(rgba):
    """Fill fully transparent pixels with nearby opaque colour so texture
    filtering at the cut edge doesn't pull in black fringes."""
    arr = rgba.astype(np.float32)
    a = arr[..., 3] / 255.0
    out = arr[..., :3].copy()
    hole = a < 0.5
    for radius in (2, 6, 16, 48):
        den = blur_f(a, radius)
        for c in range(3):
            est = blur_f(arr[..., c] * a, radius) / np.maximum(den, 1e-4)
            fill = hole & (den > 1e-3)
            out[..., c][fill] = est[fill]
        hole = hole & ~(den > 1e-3)
    arr[..., :3] = out
    return arr.clip(0, 255).astype(np.uint8)


def rdp(points, eps):
    if len(points) < 3:
        return points
    p = np.asarray(points, dtype=float)
    a, b = p[0], p[-1]
    ab = b - a
    n = np.hypot(*ab) or 1.0
    d = np.abs(ab[0] * (p[:, 1] - a[1]) - ab[1] * (p[:, 0] - a[0])) / n
    i = int(d.argmax())
    if d[i] > eps:
        return rdp(points[: i + 1], eps)[:-1] + rdp(points[i:], eps)
    return [points[0], points[-1]]


def row_polygon(mask, step=2, eps=0.7):
    """Polygon around a row-convex region: down the left edge, up the right."""
    rows = np.where(mask.any(axis=1))[0]
    ys = list(range(rows.min(), rows.max() + 1, step))
    if ys[-1] != rows.max():
        ys.append(rows.max())
    left, right = [], []
    for y in ys:
        xs = np.where(mask[y])[0]
        edge_y = float(y + 1 if y == rows.max() else y)  # bottom row closes on its lower edge
        left.append((float(xs.min()), edge_y))
        right.append((float(xs.max() + 1), edge_y))
    return rdp(left, eps) + rdp(right[::-1], eps)


def interior_holes(solid):
    h, w = solid.shape
    empty = ~solid
    seen = np.zeros_like(empty)
    holes = []
    for y0, x0 in zip(*np.where(empty)):
        if seen[y0, x0]:
            continue
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        pts, touches_border = [], False
        while q:
            y, x = q.popleft()
            pts.append((y, x))
            if y in (0, h - 1) or x in (0, w - 1):
                touches_border = True
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and empty[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    q.append((ny, nx))
        if not touches_border and len(pts) > 120:
            m = np.zeros_like(empty)
            ys, xs = zip(*pts)
            m[list(ys), list(xs)] = True
            holes.append(m)
    return holes


def relief(img_l):
    lum = np.array(img_l, dtype=np.float32)
    return np.clip(128 + (lum - blur_f(lum, 6)) * 1.6, 0, 255).astype(np.uint8)


def dark_hubs(rgb):
    """Centres of the two see-through hub openings in a photo shot on black."""
    mx = rgb.max(axis=2)
    h, w = mx.shape
    dark = mx < 22
    seen = np.zeros_like(dark)
    hubs = []
    for y0, x0 in zip(*np.where(dark)):
        if seen[y0, x0]:
            continue
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        pts, border = [], False
        while q:
            y, x = q.popleft()
            pts.append((y, x))
            if y in (0, h - 1) or x in (0, w - 1):
                border = True
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and dark[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    q.append((ny, nx))
        ys_, xs_ = np.array(pts).T
        aspect = (np.ptp(xs_) + 1) / (np.ptp(ys_) + 1)
        if not border and 6000 < len(pts) < 30000 and 0.85 < aspect < 1.18:
            hubs.append((xs_.mean() + 0.5, ys_.mean() + 0.5))
    return sorted(hubs)


def build_back(src, front_hub_u, out_w, out_h):
    """Register the back photo so back.webp(u, v) shows what sits physically
    behind face.webp(u, v): mirrored in x, with a piecewise-linear warp that
    pins both hubs and both edges (the two shots differ by a few pixels)."""
    im = Image.open(src).convert("RGB")
    rgb = np.array(im).astype(int)
    ys, xs = np.where(rgb.max(axis=2) > 45)
    pad = 2
    box = (xs.min() - pad, ys.min() - pad, xs.max() + pad + 1, ys.max() + pad + 1)
    bw, bh = box[2] - box[0], box[3] - box[1]
    hubs_u = [(x - box[0]) / bw for x, _ in dark_hubs(rgb)]
    if len(hubs_u) != 2:
        raise SystemExit(f"expected 2 hub openings in the back photo, found {len(hubs_u)}")

    knots_u = [0.0, front_hub_u[0], front_hub_u[1], 1.0]
    knots_src = [1.0, hubs_u[1], hubs_u[0], 0.0]  # front-left hub sits behind back-right
    src_u = np.interp((np.arange(out_w) + 0.5) / out_w, knots_u, knots_src)

    crop = np.array(im.crop(box).resize((bw * 2, out_h), Image.LANCZOS)).astype(np.float32)
    sx = np.clip(src_u * crop.shape[1] - 0.5, 0, crop.shape[1] - 1.001)
    x0 = np.floor(sx).astype(int)
    f = (sx - x0)[None, :, None]
    back = crop[:, x0] * (1 - f) + crop[:, x0 + 1] * f
    back_img = Image.fromarray(back.clip(0, 255).astype(np.uint8), "RGB")
    back_img = back_img.filter(ImageFilter.UnsharpMask(radius=1.6, percent=55, threshold=2))
    back_img.save(OUT_IMG / "back.webp", quality=92, method=6)
    half = back_img.resize((out_w // 2, out_h // 2), Image.LANCZOS)
    Image.fromarray(relief(half.convert("L")), "L").resize((out_w, out_h), Image.LANCZOS).save(OUT_IMG / "back-bump.jpg", quality=90)
    print(f"back hubs u {np.round(hubs_u, 4)}  ->  front hubs u {np.round(front_hub_u, 4)}")
    return np.array(half)


def match_back_holes(back_half, front_holes, cw, ch):
    """Trace each through-hole again from the back photo (in front-UV space),
    so each shell half's holes match its own photo exactly."""
    comps = interior_holes(back_half.max(axis=2) >= 22)
    stats = []
    for m in comps:
        ys_, xs_ = np.where(m)
        stats.append((m, xs_.mean() + 0.5, ys_.mean() + 0.5, len(xs_)))
    out = []
    for fh in front_holes:
        best = None
        for m, cx, cy, area in stats:
            d = np.hypot((cx - fh["cx"]) / cw, (cy - fh["cy"]) / ch)
            if d < 0.025 and 0.4 < area / fh["area"] < 3 and (best is None or d < best[0]):
                best = (d, m, cx, cy, area)
        if best is None:
            out.append(fh["poly"])
        elif fh["hub"]:
            _, _, cx, cy, area = best
            r = np.sqrt(area / np.pi) * 0.97
            ang = np.linspace(0, 2 * np.pi, 72, endpoint=False)
            out.append([(cx + r * np.cos(a), cy + r * np.sin(a)) for a in ang])
        else:
            out.append(row_polygon(best[1], step=1, eps=0.5))
    return out


def main(src, back_src=None):
    im = Image.open(src).convert("RGBA")
    alpha = np.array(im)[..., 3]
    ys, xs = np.where(alpha > 10)
    pad = 2
    box = (max(xs.min() - pad, 0), max(ys.min() - pad, 0), min(xs.max() + pad + 1, im.width), min(ys.max() + pad + 1, im.height))
    crop = im.crop(box)
    cw, ch = crop.size

    OUT_IMG.mkdir(parents=True, exist_ok=True)
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)

    big = crop.resize((cw * 2, ch * 2), Image.LANCZOS)
    rgb = big.convert("RGB").filter(ImageFilter.UnsharpMask(radius=1.6, percent=55, threshold=2))
    face = np.dstack([np.array(rgb), np.array(big.getchannel("A"))])

    solid = np.array(crop.getchannel("A")) >= ALPHA_CUT
    front_holes = []
    yy, xx = np.mgrid[0 : face.shape[0], 0 : face.shape[1]]
    for m in interior_holes(solid):
        ys_, xs_ = np.where(m)
        area, bw, bh = len(xs_), np.ptp(xs_) + 1, np.ptp(ys_) + 1
        cx, cy = xs_.mean() + 0.5, ys_.mean() + 0.5
        hole = {"cx": cx, "cy": cy, "area": area, "hub": False}
        if area > 5000 and 0.7 < bw / bh < 1.4:
            # hub spindle: the photo has a blurry see-through blob here; use a
            # clean circular hole and make the face alpha agree with it
            r = np.sqrt(area / np.pi)
            ang = np.linspace(0, 2 * np.pi, 72, endpoint=False)
            hole.update(hub=True, poly=[(cx + r * np.cos(a), cy + r * np.sin(a)) for a in ang])
            d = np.hypot((xx + 0.5) / 2 - cx, (yy + 0.5) / 2 - cy)
            face[..., 3][d < r] = 0
            face[..., 3][(d >= r) & (d < r * 1.5)] = 255
        elif bw / bh < 0.45:
            # light leaking past the tape packs in the window; the back photo has
            # tape there, so paint it as the dark tape gap rather than a hole
            up = Image.fromarray(m.astype(np.uint8) * 255).resize((cw * 2, ch * 2), Image.NEAREST)
            gap = np.array(up.filter(ImageFilter.MaxFilter(5))) > 0
            face[gap, :3] = (11, 9, 8)
            face[gap, 3] = 255
            continue
        else:
            hole["poly"] = row_polygon(m, step=1, eps=0.5)
        front_holes.append(hole)

    Image.fromarray(bleed_colour(face), "RGBA").save(OUT_IMG / "face.webp", quality=92, method=6)
    Image.fromarray(relief(crop.convert("L")), "L").resize((cw * 2, ch * 2), Image.LANCZOS).save(OUT_IMG / "bump.jpg", quality=90)

    back_polys = [h["poly"] for h in front_holes]
    if back_src:
        hub_u = sorted(h["cx"] / cw for h in front_holes if h["hub"])
        back_half = build_back(back_src, hub_u, cw * 2, ch * 2)
        back_polys = match_back_holes(back_half, front_holes, cw, ch)

    norm = lambda poly: [[round(float(x) / cw, 5), round(float(y) / ch, 5)] for x, y in poly]
    shape = {
        "aspect": round(ch / cw, 6),
        "outline": norm(row_polygon(solid)),
        "frontHoles": [norm(h["poly"]) for h in front_holes],
        "backHoles": [norm(p) for p in back_polys],
    }
    OUT_JSON.write_text(json.dumps(shape))
    print(f"crop {cw}x{ch}  outline pts {len(shape['outline'])}  holes front/back {len(front_holes)}/{len(back_polys)}")


if __name__ == "__main__":
    front = sys.argv[1] if len(sys.argv) > 1 else str(ROOT / "assets-src" / "cassette-photo.webp")
    back = sys.argv[2] if len(sys.argv) > 2 else str(ROOT / "assets-src" / "cassette-photo-back.webp")
    main(front, back if Path(back).exists() else None)
