/** Energy gate for bounded PCM segments. This is deliberately conservative in noisy rooms. */
export class VoiceActivity {
  private voicedSeconds = 0;

  private readonly sampleRate: number;
  private readonly threshold: number;

  constructor(sampleRate: number, threshold = 0.009) {
    this.sampleRate = sampleRate;
    this.threshold = threshold;
  }

  observe(frame: Float32Array) {
    let energy = 0;
    for (let i = 0; i < frame.length; i += 16) energy += frame[i] * frame[i];
    const rms = Math.sqrt(energy / Math.max(1, Math.ceil(frame.length / 16)));
    if (rms >= this.threshold) this.voicedSeconds += frame.length / this.sampleRate;
    return Math.min(1, rms * 5);
  }

  take() {
    const active = this.voicedSeconds >= 0.12;
    this.voicedSeconds = 0;
    return active;
  }
}
