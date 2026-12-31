/* Keeps a 3D scene smooth on slow graphics chips: watches how long its frames
   really take and, only if they fall behind, draws it with slightly fewer pixels.
   Nothing is switched off, and a machine that keeps up always gets full detail.
   Changing the resolution costs one long frame, so it only happens while the page is still. */
import { velocity } from "./smoothScroll";

const GOOD = 1000 / 85; /* ms; slower than this for a while and the scene steps down */

export class Governor {
  private last = 0;
  private sum = 0;
  private n = 0;
  private level = 0;
  private wait = 0;
  private due = false;
  private refresh = 1000 / 60;
  constructor(
    private readonly levels: number[],
    private readonly apply: (scale: number) => void,
  ) {}

  /** call once per drawn frame */
  tick(now: number) {
    if (this.due && Math.abs(velocity.get()) < 0.05) {
      this.due = false;
      this.last = now;
      this.apply(this.levels[++this.level]);
      this.wait = 2; /* let the change show before judging again */
      return;
    }
    const dt = now - this.last;
    this.last = now;
    if (dt > 120 || dt <= 0) return; /* a pause or a hidden tab, not a slow frame */
    this.sum += dt;
    if (++this.n < 40) return;
    const mean = this.sum / this.n;
    this.sum = this.n = 0;
    this.refresh = Math.min(this.refresh, Math.max(mean, 4));
    if (this.due || this.wait-- > 0) return;
    if (mean > Math.max(GOOD, this.refresh * 1.2) && this.level < this.levels.length - 1) this.due = true;
  }
}
