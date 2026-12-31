/* Geometry of the archive (where the cards land after the rail). Stage pixels.

     ARC—001 · 07 releases                              ///  click a tape to load it
     THE ARCHIVE.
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
  const wide = vw >= 900;
  const n = Math.min(total, wide ? MAX_WIDE : (vw >= 600 ? 4 : 3) * MAX_ROWS);
  const L = wide ? Math.max(48, vw * 0.058) : 20;
  const rowW = vw - 2 * L;
  const top = vw >= 768 ? 92 : 76;

  const title = clamp(Math.min(vw * 0.049, vh * 0.105), 40, 96);
  const headH = 40 + title;
  const barH = wide ? clamp(vh * 0.18, 112, 150) : clamp(vh * 0.17, 100, 128);
  const barY = vh - barH - clamp(vh * 0.045, 16, 40);
  const raise = clamp(vh * 0.032, 14, 28);

  const cols = wide ? n : vw >= 600 ? 4 : 3;
  const rows = Math.ceil(n / cols);
  const minGap = wide ? Math.max(16, vw * 0.0125) : 12;

  const areaTop = top + headH + raise + 16;
  const areaBottom = barY - clamp(vh * 0.04, 18, 36);
  const byWidth = (rowW - (cols - 1) * minGap) / cols;
  const byHeight = (areaBottom - areaTop - (rows - 1) * minGap) / rows / CASE_H;
  const cw = Math.max(60, Math.min(byWidth, byHeight, 260));
  const ch = cw * CASE_H;
  /* cards spread across the full width, so the row lines up with the bar's edges */
  const gap = cols > 1 ? (rowW - cols * cw) / (cols - 1) : 0;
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
