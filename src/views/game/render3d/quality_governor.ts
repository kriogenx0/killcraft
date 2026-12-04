// Decides the graphics quality level from frame times: step down while frames stay slow, step back up
// once they've been quick for a while. Kept free of three.js so it can be tested on its own.

/** smoothed ms per frame above which quality steps down (under ~38 fps) */
export const SLOW_MS = 26;
/** smoothed ms per frame below which quality may step back up (over ~48 fps); the gap to SLOW_MS keeps it from flickering */
export const FAST_MS = 21;
/** seconds frames must stay slow before stepping down */
const DOWN_AFTER = 1.5;
/** seconds frames must stay quick before stepping up (doubles each time a step up is quickly undone) */
const UP_AFTER = 5, UP_AFTER_MAX = 120;
/** a stepped-up level that held this long without slowing down clears the step-up wait back to UP_AFTER */
const SETTLED = 45;
/** after stepping down, frames from JUDGE_FROM to JUDGE_TO seconds are compared with the frames before it */
const JUDGE_FROM = 0.75, JUDGE_TO = 3;
/** seconds at the lowest level with frames still slow before that's reported again */
const STILL_SLOW = 20;

export type QualityEvent =
  | { kind: 'down'; from: number; to: number; fps: number }
  | { kind: 'up'; from: number; to: number }
  /** stepping down didn't make frames quicker (slow for another reason, e.g. a 30 fps cap or a busy CPU): back up */
  | { kind: 'undo'; from: number; to: number }
  | { kind: 'still-slow'; level: number; fps: number };

export class QualityGovernor {
  level = 0;
  /** smoothed ms per frame */
  ms = (SLOW_MS + FAST_MS) / 2;
  private slowFor = 0;
  private fastFor = 0;
  private upAfter = UP_AFTER;
  private lastUp = -1e9;
  /** seconds since the last step up, while it holds (-1 when the last change was a step down) */
  private heldFor = -1;
  private stillSlowFor = 0;
  /** while judging a step down: the frame time before it, and the frames since */
  private judge: { from: number; before: number; t: number; sum: number; n: number } | null = null;
  /** frames this slow (or quicker) aren't helped by lower quality, so don't step down for them */
  private noHelpMs = 0;

  readonly levels: number;
  constructor(levels: number) { this.levels = levels; }

  /** Feed one frame (now and dt in ms). Returns what changed, if anything; `level` is already updated. */
  frame(now: number, dtMs: number): QualityEvent | null {
    const dt = dtMs / 1000;
    this.ms = this.ms * 0.95 + dtMs * 0.05;
    const ms = this.ms, top = this.levels - 1;

    if (this.judge) {
      const j = this.judge;
      j.t += dt;
      if (j.t >= JUDGE_FROM) { j.sum += dtMs; j.n++; }
      if (j.t >= JUDGE_TO) {
        this.judge = null;
        const after = j.sum / Math.max(1, j.n);
        if (after > j.before * 0.9 && after > FAST_MS) {
          // under 10% quicker and still not quick: quality isn't what's slowing frames down
          const from = this.level;
          this.level = j.from;
          this.heldFor = -1;
          this.noHelpMs = j.before * 1.25;
          this.reset();
          return { kind: 'undo', from, to: this.level };
        }
      }
    }

    const slow = ms > SLOW_MS && ms > this.noHelpMs;
    this.slowFor = slow ? this.slowFor + dt : 0;
    // brief hitches (a big blast, garbage collection) slow the count rather than restarting it
    this.fastFor = ms < FAST_MS ? this.fastFor + dt : Math.max(0, this.fastFor - dt * 2);
    if (ms < FAST_MS) this.noHelpMs = 0;
    if (ms <= SLOW_MS) this.stillSlowFor = 0;
    if (this.heldFor >= 0 && (this.heldFor += dt) > SETTLED) { this.upAfter = UP_AFTER; this.heldFor = -1; }

    if (this.judge) return null;
    if (this.slowFor > DOWN_AFTER && this.level < top) {
      // falling back soon after stepping up: that level is too much, so wait longer before trying it again
      if (now - this.lastUp < 15000) this.upAfter = Math.min(UP_AFTER_MAX, this.upAfter * 2);
      const from = this.level;
      this.level++;
      this.heldFor = -1;
      this.judge = { from, before: ms, t: 0, sum: 0, n: 0 };
      this.reset();
      return { kind: 'down', from, to: this.level, fps: 1000 / ms };
    }
    if (this.level === top && slow && (this.stillSlowFor += dt) > STILL_SLOW) {
      this.stillSlowFor = 0;
      return { kind: 'still-slow', level: this.level, fps: 1000 / ms };
    }
    if (this.fastFor > this.upAfter && this.level > 0) {
      const from = this.level;
      this.level--;
      this.lastUp = now;
      this.reset();
      this.heldFor = 0;
      return { kind: 'up', from, to: this.level };
    }
    return null;
  }

  private reset(): void {
    this.slowFor = this.fastFor = 0;
    this.ms = (SLOW_MS + FAST_MS) / 2; // judge the new level on its own frames
  }
}
