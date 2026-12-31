/* The tape ribbon as a string: a smooth resting curve sampled into points, each
   free to move along the curve's normal. Neighbours pull on each other, so a
   pluck travels along the tape and dies away. Distances are in pixels. */
const M = 84;
const TENSION = 2600;
const RETURN = 46;
const DAMPING = 3.1;
const STEP = 1 / 180;

export type Point = { x: number; y: number };

export class Ribbon {
  private base: Point[] = [];
  private nx = new Float32Array(M);
  private ny = new Float32Array(M);
  private off = new Float32Array(M);
  private vel = new Float32Array(M);
  private rest = 0;
  length = 1;
  awake = false;

  /** take the resting shape from SVG path data */
  shape(d: string) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    this.length = path.getTotalLength();
    this.base = Array.from({ length: M }, (_, i) => {
      const p = path.getPointAtLength((this.length * i) / (M - 1));
      return { x: p.x, y: p.y };
    });
    for (let i = 0; i < M; i++) {
      const a = this.base[Math.max(0, i - 1)];
      const b = this.base[Math.min(M - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      this.nx[i] = -(b.y - a.y) / l;
      this.ny[i] = (b.x - a.x) / l;
    }
    this.off.fill(0);
    this.vel.fill(0);
  }

  /** the pointer sweeping through (x, y) at (vx, vy) px/s drags the tape with it */
  pluck(x: number, y: number, vx: number, vy: number, reach: number) {
    let near = 0;
    let best = Infinity;
    this.base.forEach((b, i) => {
      const d = Math.hypot(b.x + this.nx[i] * this.off[i] - x, b.y + this.ny[i] * this.off[i] - y);
      if (d < best) [best, near] = [d, i];
    });
    if (best > reach) return;
    const push = Math.max(-520, Math.min(520, vx * this.nx[near] + vy * this.ny[near]));
    for (let i = 0; i < M; i++) this.vel[i] += push * 0.5 * Math.exp(-(((i - near) / 3.4) ** 2));
    this.awake = true;
  }

  /** scroll speed runs a shiver down the tape */
  shiver(amount: number, t: number) {
    for (let i = 0; i < M; i++) this.vel[i] += amount * Math.sin(i * 0.34 - t * 9);
    this.awake = true;
  }

  advance(dt: number) {
    if (!this.awake) return;
    const { off, vel } = this;
    this.rest += dt;
    let energy = 0;
    while (this.rest >= STEP) {
      this.rest -= STEP;
      energy = 0;
      for (let i = 1; i < M - 1; i++) {
        vel[i] += (TENSION * (off[i - 1] + off[i + 1] - 2 * off[i]) - RETURN * off[i] - DAMPING * vel[i]) * STEP;
      }
      /* held where it leaves the reel (left) and off screen (right) */
      for (let i = 1; i < M - 1; i++) {
        const hold = Math.min(1, i / 12, (M - 1 - i) / 6);
        off[i] = Math.max(-44, Math.min(44, off[i] + vel[i] * STEP)) * (0.96 + 0.04 * hold);
        energy = Math.max(energy, Math.abs(off[i]), Math.abs(vel[i]) * 0.05);
      }
    }
    if (energy && energy < 0.05) {
      off.fill(0);
      vel.fill(0);
      this.awake = false;
    }
  }

  private pt(i: number): Point {
    return { x: this.base[i].x + this.nx[i] * this.off[i], y: this.base[i].y + this.ny[i] * this.off[i] };
  }

  /** point at fraction f of the tape */
  at(f: number): Point {
    const q = Math.min(0.9999, Math.max(0, f)) * (M - 1);
    const i = Math.floor(q);
    const [a, b, t] = [this.pt(i), this.pt(i + 1), q - i];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  /** highest and lowest the tape hangs */
  get span(): [number, number] {
    return [Math.min(...this.base.map((p) => p.y)), Math.max(...this.base.map((p) => p.y))];
  }

  /** trace the first part (0..1) of the tape through its current points */
  trace(ctx: CanvasRenderingContext2D, part: number) {
    const q = Math.min(1, part) * (M - 1);
    const last = Math.min(M - 1, Math.floor(q));
    let p = this.pt(0);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    for (let i = 1; i < last; i++) {
      p = this.pt(i);
      const n = this.pt(i + 1);
      ctx.quadraticCurveTo(p.x, p.y, (p.x + n.x) / 2, (p.y + n.y) / 2);
    }
    p = this.at(part);
    ctx.lineTo(p.x, p.y);
  }
}
