/** Collect a phrase until a silence gap, with a hard cap for continuous speech. */
export class PhraseBoundary {
  private elapsed = 0;
  private speech = 0;
  private silence = 0;

  private readonly gapMs: number;
  private readonly maxMs: number;
  private readonly threshold: number;

  constructor(gapMs = 520, maxMs = 6500, threshold = .009) {
    this.gapMs = gapMs;
    this.maxMs = maxMs;
    this.threshold = threshold;
  }

  get started() { return this.speech > 0; }

  observe(level: number, durationMs: number) {
    if (level >= this.threshold) {
      this.speech += durationMs;
      this.silence = 0;
    } else if (this.started) this.silence += durationMs;
    if (!this.started) return "idle";
    this.elapsed += durationMs;
    if (this.elapsed >= this.maxMs) return this.speech >= 120 ? "flush" : "discard";
    if (this.silence < this.gapMs) return "capture";
    return this.speech >= 120 ? "flush" : "discard";
  }

  reset() { this.elapsed = 0; this.speech = 0; this.silence = 0; }
}
