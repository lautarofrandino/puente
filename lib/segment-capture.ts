import { openMicrophone } from "./audio-capture";
import { PhraseBoundary } from "./phrase-boundary";
import { VoiceActivity } from "./voice-activity";

const secondsPerSegment = 10;

function wave(samples: Int16Array, sampleRate: number) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  tag(0, "RIFF");
  view.setUint32(4, buffer.byteLength - 8, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i], true);
  return new Blob([buffer], { type: "audio/wav" });
}

export async function recordSegments(
  upload: (audio: Blob, startMs: number, audioDurationMs: number) => Promise<void>,
  onError: (error: unknown) => void,
  signal: AbortSignal,
  options?: { adaptive?: boolean; inputStream?: MediaStream; maxPending?: number; context?: AudioContext; level: (level: number) => void; skipSilence?: boolean; deviceId?: string; phrases?: boolean },
) {
  const context = options?.context ?? new AudioContext({ sampleRate: 16_000 });
  let stream: MediaStream | undefined;
  let processor: ScriptProcessorNode | undefined;
  let input: MediaStreamAudioSourceNode | undefined;
  let output: GainNode | undefined;
  let closed = false;
  let failed = false;
  let paused = false;
  let hardwarePaused = false;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let queue = Promise.resolve();
  let pending = 0;
  const sampleRate = context.sampleRate;
  const activity = new VoiceActivity(sampleRate);
  const phrase = options?.phrases ? new PhraseBoundary() : undefined;
  const preRoll: Float32Array[] = [];
  let preRollSamples = 0;
  const samples = new Int16Array(sampleRate * secondsPerSegment);
  let length = 0;
  let position = 0;
  let quietSamples = 0;
  let lastMeter = 0;

  function close() {
    if (closed) return;
    closed = true;
    if (holdTimer) clearTimeout(holdTimer);
    signal.removeEventListener("abort", close);
    if (processor) {
      processor.onaudioprocess = null;
      processor.disconnect();
    }
    input?.disconnect();
    output?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());
    options?.level(0);
    if (!options?.context) void context.close().catch(() => {});
  }

  function fail(error: unknown) {
    if (failed || signal.aborted) return;
    failed = true;
    close();
    onError(error);
  }

  function syncTracks() {
    stream?.getAudioTracks().forEach((track) => { track.enabled = !paused && !hardwarePaused; });
    if (paused || hardwarePaused) options?.level(0);
  }

  function append(frame: Float32Array) {
    for (const sample of frame) {
      if (length >= samples.length) break;
      const clamped = Math.max(-1, Math.min(1, sample));
      samples[length++] = Math.round(clamped * (clamped < 0 ? 32768 : 32767));
    }
  }

  function flush() {
    if (!length || failed || signal.aborted) return;
    const start = Math.round(position * 1000 / sampleRate);
    const count = length;
    quietSamples = 0;
    position += count;
    length = 0;
    const voiced = activity.take();
    if (options?.skipSilence && !voiced) return;
    if (pending >= (options?.maxPending ?? 3)) {
      fail(new Error("Audio processing is too slow. Captured captions can still be saved."));
      return;
    }
    const audio = wave(samples.subarray(0, count), sampleRate);
    pending++;
    if (phrase && !closed) {
      hardwarePaused = true;
      syncTracks();
    }
    queue = queue.then(async () => {
      if (!signal.aborted && !failed) await upload(audio, start, count * 1000 / sampleRate);
    }).catch(fail).finally(() => {
      pending--;
      if (phrase && !closed) {
        holdTimer = setTimeout(() => {
          hardwarePaused = false;
          syncTracks();
        }, 220);
      }
    });
  }

  signal.addEventListener("abort", close, { once: true });
  try {
    signal.throwIfAborted();
    const resumed = context.resume();
    void resumed.catch(() => {});
    stream = options?.inputStream?.clone() ?? await openMicrophone(signal, options?.deviceId);
    let resumeTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([resumed, new Promise<never>((_, reject) => {
        resumeTimeout = setTimeout(() => reject(new Error("The browser blocked the microphone audio context.")), 3500);
      })]);
    } finally {
      if (resumeTimeout) clearTimeout(resumeTimeout);
    }
    signal.throwIfAborted();
    processor = context.createScriptProcessor(phrase ? 1024 : 4096, 1, 1);
    processor.onaudioprocess = (event) => {
      if (paused || hardwarePaused || closed) return;
      const frame = event.inputBuffer.getChannelData(0);
      const now = performance.now();
      const level = activity.observe(frame);
      if (options && now - lastMeter > 100) {
        lastMeter = now;
        options.level(level);
      }
      if (phrase) {
        const wasSpeaking = phrase.started;
        const boundary = phrase.observe(level / 5, frame.length * 1000 / sampleRate);
        if (boundary === "idle") {
          preRoll.push(frame.slice());
          preRollSamples += frame.length;
          while (preRollSamples > sampleRate * .24) preRollSamples -= preRoll.shift()!.length;
          return;
        }
        if (!wasSpeaking) {
          for (const earlier of preRoll) append(earlier);
          preRoll.length = 0;
          preRollSamples = 0;
        }
        append(frame);
        if (boundary === "flush") { phrase.reset(); flush(); }
        if (boundary === "discard") { phrase.reset(); activity.take(); length = 0; }
        return;
      }
      if (options?.adaptive) {
        quietSamples = level < .045 ? quietSamples + frame.length : 0;
        if (length >= sampleRate * 3 && quietSamples >= sampleRate * .45) flush();
      }
      for (const sample of frame) {
        if (closed) break;
        const safeSample = Math.max(-1, Math.min(1, sample));
        samples[length++] = Math.round(safeSample * (safeSample < 0 ? 32768 : 32767));
        if (length === samples.length) flush();
      }
    };
    const source = input = context.createMediaStreamSource(stream);
    const silent = output = context.createGain();
    silent.gain.value = 0;
    source.connect(processor);
    processor.connect(silent);
    silent.connect(context.destination);
  } catch (error) {
    close();
    throw error;
  }
  return {
    stop: async () => {
      close();
      flush();
      await queue;
    },
    pause: (value: boolean) => {
      paused = value;
      syncTracks();
    },
  };
}
