/* Geometry of the archive (where the cards land after the rail). Stage pixels.

     THE ARCHIVE.                     Side by side, they read like a diary.
     [01] [02] [03] [04] [▲05] [06] [07]      ← one row; the loaded tape sits raised
     ╭ cover · title · tracklist · transport ───────────────────────────╮
     ╰──────────────────────────────────────────────────────────────────╯
   The row and the bar always span the same full content width; heights scale
   with the stage so short screens (laptops, display scaling) still fit.
   Narrow screens wrap the row (4 or 3 columns) and keep the bar below.
   A long catalogue shows as many slots as fit well; the row then slides to
   keep the loaded tape in view (see ShelfSection). */
const MAX_WIDE = 9;
const MAX_ROWS = 3;

export type Box = { x: number; y: number; w: number; h: number };
export type Slot = { x: number; y: number; w: number }; /* centre + case width */
export type ArchiveGeo = {
  wide: boolean;
  slots: Slot[]; /* left to right; fewer than the releases when there are many */
  head: Box;
  bar: Box;
  raise: number; /* how far the loaded tape lifts out of the row */
  title: number; /* heading font size */
  cw: number;
  ch: number;
};

/* a case is its width × this tall: 3.8% top padding + square artwork + 18% caption */
export const CASE_H = 1.142;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function archiveGeo(vw: number, vh: number, total: number): ArchiveGeo {
  const short = vh < 480; /* a phone on its side */
  const wide = vw >= 900 || (short && vw >= 560);
  const n = Math.min(total, wide ? MAX_WIDE : (vw >= 600 ? 4 : 3) * MAX_ROWS);
  const L = wide ? Math.max(48, vw * 0.058) : vw >= 768 ? 48 : 20;
  const rowW = vw - 2 * L;
  const top = short ? 58 : vw >= 768 ? 96 : 74;

  const title = wide ? clamp(Math.min(vw * 0.062, vh * 0.135), 34, 122) : clamp(Math.min(vw * 0.15, vh * 0.085), 40, 84);
  const headH = title + (wide ? 10 : 36);
  const barH = short ? 76 : wide ? clamp(vh * 0.18, 112, 150) : 122;
  const barY = vh - barH - clamp(vh * 0.045, 16, 40);
  const raise = wide && !short ? clamp(vh * 0.032, 8, 28) : 0;

  const minGap = wide ? Math.max(16, vw * 0.0125) : 12;

  const areaTop = top + headH + raise + 16;
  const areaBottom = barY - clamp(vh * 0.04, 18, 36);
  /* narrow screens try a few grids and keep the one with the biggest tapes */
  const fit = (cols: number) => {
    const rows = Math.ceil(n / cols);
    const byWidth = (rowW - (cols - 1) * minGap) / cols;
    const byHeight = (areaBottom - areaTop - (rows - 1) * minGap) / rows / CASE_H;
    return { cols, rows, w: Math.min(byWidth, byHeight, 260) };
  };
  const { cols, rows, w } = (wide ? [n] : [2, 3, 4, 5].filter((c) => c <= n)).map(fit).reduce((a, b) => (b.w > a.w + 1 ? b : a));
  const cw = Math.max(44, w);
  const ch = cw * CASE_H;
  /* cards spread across the full width, so the row lines up with the bar's edges */
  const gap = cols > 1 ? Math.min((rowW - cols * cw) / (cols - 1), wide ? 1e4 : 30) : 0;
  const vGap = Math.min(gap, minGap * 1.5);

  const blockH = rows * ch + (rows - 1) * vGap;
  const y0 = areaTop + Math.max(0, (areaBottom - areaTop - blockH) / 2);

  const slots: Slot[] = [];
  for (let k = 0; k < n; k++) {
    const row = Math.floor(k / cols);
    const col = k % cols;
    const inRow = row === rows - 1 ? n - row * cols : cols;
    const rowGap = inRow === cols ? gap : minGap; /* a short last row stays centred and compact */
    slots.push({ x: vw / 2 + (col - (inRow - 1) / 2) * (cw + rowGap), y: y0 + row * (ch + vGap) + ch / 2, w: cw });
  }

  return {
    wide,
    slots,
    head: { x: L, y: top, w: rowW, h: headH },
    bar: { x: L, y: barY, w: rowW, h: barH },
    raise,
    title,
    cw,
    ch,
  };
}
