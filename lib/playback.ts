import { playbackQueue } from "./playback-queue";
import type { Language } from "./languages";
import { CommunicationError, communicationRequest, readTimings, type Timings } from "./communication-client";

import { isVoiceCode, VoiceError, type VoiceCode } from "./voice-errors";
import { inspectVoiceWav } from "./voice-wav";

type Clip = {
  text: string;
  language: Language;
  voice?: string;
  rate?: number;
  volume?: number;
  token: () => Promise<string | undefined>;
  onPlaying?: (playing: boolean) => void;
  onError?: (code: VoiceCode) => void;
  onFallback?: (code?: VoiceCode) => void;
  allowBrowserFallback?: boolean;
  queuedAt?:number;
  onQueue?:(ms:number)=>void;
  onTiming?: (timings: Timings) => void;
};

type SelectableContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };
let context: SelectableContext | undefined;
let unlocking: Promise<void> | undefined;
let level = 1;
let gain: GainNode | undefined;
let deviceId = "";
let routing: Promise<void> | undefined;

export function outputContext() {
  return context;
}

export function setPlaybackVolume(value: number) {
  level = Math.max(0, Math.min(1, value));
  if (gain) gain.gain.value = level;
}

export function supportsOutputSelection() {
  return typeof window !== "undefined" && typeof (window.AudioContext?.prototype as SelectableContext | undefined)?.setSinkId === "function";
}

export async function setPlaybackOutput(outputId: string) {
  if (deviceId === outputId) return;
  if (context && typeof context.setSinkId === "function") {
    await context.setSinkId(outputId);
    routing = undefined;
  }
  deviceId = outputId;
}

export async function unlockPlayback() {
  if (!window.AudioContext) return;
  const fresh = !context || context.state === "closed";
  if (!context || context.state === "closed") {
    context = new AudioContext();
    gain = context.createGain();
    gain.gain.value = level;
    gain.connect(context.destination);
  }
  // Call resume during the user gesture, before awaiting device selection or network.
  if (context.state !== "running") {
    const resume = context.resume().finally(() => { if (unlocking === resume) unlocking = undefined; });
    unlocking = resume;
  }
  if (fresh) routing = deviceId && context.setSinkId ? context.setSinkId(deviceId) : undefined;
  await Promise.all([unlocking, routing]);
}

export function stopPlayback() {
  queue.stop();
}

function browserSpeech(clip: Clip, signal: AbortSignal, originalError?: VoiceCode) {
  const speech = window.speechSynthesis;
  const voices = speech?.getVoices().filter((voice) => voice.lang.toLowerCase().split("-")[0] === clip.language);
  const voice = voices?.find((voice) => voice.localService && voice.voiceURI === clip.voice) ??
    voices?.find((voice) => voice.localService);
  if (!voice) throw new VoiceError("voice_browser_unavailable");
  return new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(clip.text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.volume = level * (clip.volume ?? 1);
    utterance.rate = clip.rate ?? 1;
    const cancel = () => { speech.cancel(); done(); };
    const timeout = setTimeout(() => {
      speech.cancel();
      done(new Error("Browser voice timed out."));
    }, 25_000);
    function done(error?: Error) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      if (error) reject(error);
      else resolve();
    }
    signal.addEventListener("abort", cancel, { once: true });
    utterance.onend = () => done();
    utterance.onerror = () => done(new Error("Browser voice failed."));
    utterance.onstart = () => { clip.onFallback?.(originalError); clip.onPlaying?.(true); };
    try { if (speech.paused) speech.resume(); speech.speak(utterance); }
    catch { done(new Error("Browser voice failed.")); }
  });
}

async function playMediaFile(bytes: ArrayBuffer, clip: Clip, signal: AbortSignal) {
  const media = new Audio();
  const address = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  try {
    const output = media as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (deviceId && output.setSinkId) await output.setSinkId(deviceId).catch(() => { throw new VoiceError("voice_output_device"); });
    signal.throwIfAborted();
    media.src = address;
    media.volume = level * (clip.volume ?? 1);
    media.playbackRate = clip.rate ?? 1;
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => finish(new VoiceError("voice_interrupted")), 30_000);
      const cancel = () => finish();
      function finish(error?: unknown) {
        clearTimeout(timeout);
        signal.removeEventListener("abort", cancel);
        media.onplaying = media.onended = media.onerror = null;
        media.pause();
        if (error) reject(error);
        else resolve();
      }
      signal.addEventListener("abort", cancel, { once: true });
      media.onplaying = () => clip.onPlaying?.(true);
      media.onended = () => finish();
      media.onerror = () => finish(new VoiceError("voice_decode"));
      void media.play().catch((error) => finish(new VoiceError(error?.name === "NotAllowedError" ? "voice_autoplay" : "voice_decode")));
    });
  } finally {
    media.removeAttribute("src");
    media.load();
    URL.revokeObjectURL(address);
  }
}

async function playFile(clip: Clip, signal: AbortSignal) {
  if (level * (clip.volume ?? 1) <= 0) throw new VoiceError("voice_muted");
  const requested = performance.now();
  const response = await communicationRequest("/voice", {
    text: clip.text, language: clip.language, voice: clip.voice?.startsWith("openai:") ? clip.voice.slice(7) : undefined,
  }, clip.token, AbortSignal.any([signal, AbortSignal.timeout(23_000)]));
  const bytes = await response.arrayBuffer();
  const wave = inspectVoiceWav(bytes);
  if (!response.headers.get("Content-Type")?.startsWith("audio/wav") || !wave || wave.peak <= 128) throw new VoiceError("voice_invalid_audio");
  const received = performance.now();
  const voiceTiming = { ...readTimings(response.headers.get("Server-Timing")), speechRoundTrip: received - requested };
  const output = context;
  await routing?.catch(() => { throw new VoiceError("voice_output_device"); });
  if (output?.state !== "running" && unlocking) {
    await Promise.race([unlocking.catch(() => {}), new Promise<void>((resolve) => setTimeout(resolve, 1500))]);
  }
  signal.throwIfAborted();
  const decoded = output?.state === "running" ? await output.decodeAudioData(bytes.slice(0)).catch(() => null) : null;
  clip.onTiming?.({ ...voiceTiming, decode: performance.now() - received });
  signal.throwIfAborted();
  if (!decoded || !output || output.state !== "running") {
    await playMediaFile(bytes, clip, signal);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const source = output.createBufferSource();
    source.buffer = decoded;
    source.playbackRate.value = clip.rate ?? 1;
    const clipGain = output.createGain();
    clipGain.gain.value = clip.volume ?? 1;
    source.connect(clipGain);
    clipGain.connect(gain ?? output.destination);
    const onStateChange = () => {
      if (output.state !== "running") finish(new VoiceError("voice_interrupted"));
    };
    const cancel = () => finish();
    const timeout = setTimeout(() => finish(new VoiceError("voice_interrupted")), (decoded.duration / source.playbackRate.value + 3) * 1000);
    function finish(error?: unknown) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      output!.removeEventListener("statechange", onStateChange);
      source.onended = null;
      try { source.stop(); } catch { /* Source already stopped. */ }
      source.disconnect();
      clipGain.disconnect();
      if (error) reject(error);
      else resolve();
    }
    source.onended = () => finish();
    signal.addEventListener("abort", cancel, { once: true });
    output.addEventListener("statechange", onStateChange);
    try { source.start(); clip.onPlaying?.(true); }
    catch (error) { finish(error); }
  });
}

function playbackError(error: unknown): VoiceCode {
  if (error instanceof VoiceError) return error.code;
  if (error instanceof CommunicationError) {
    if (isVoiceCode(error.code)) return error.code;
    if (error.status === 401) return "voice_session";
    if (error.status === 429) return "voice_quota_exhausted";
    if (error.status === 503) return "voice_config";
    return "voice_provider_unavailable";
  }
  if (error instanceof TypeError) return "voice_network";
  if (error instanceof DOMException && error.name === "TimeoutError") return "voice_provider_timeout";
  return "voice_interrupted";
}

const queue = playbackQueue<Clip>(async (clip, signal) => {
  if(clip.queuedAt!==undefined)clip.onQueue?.(performance.now()-clip.queuedAt);
  let started = false;
  const monitored: Clip = { ...clip, onPlaying: (playing) => {
    started ||= playing;
    clip.onPlaying?.(playing);
  } };
  try {
    if (clip.voice && !clip.voice.startsWith("openai:") && clip.onFallback) {
      if (level * (clip.volume ?? 1) <= 0) throw new VoiceError("voice_muted");
      await browserSpeech(monitored, signal);
    } else await playFile(monitored, signal);
  } catch (error) {
    if (signal.aborted) return;
    const code = playbackError(error);
    if (process.env.NODE_ENV === "development") {
      console.warn("[Puente voice]", { code, ...(error instanceof CommunicationError && { status: error.status }) });
    }
    const fallback = !started && clip.allowBrowserFallback !== false && clip.onFallback &&
      (!clip.voice || clip.voice.startsWith("openai:")) && code !== "voice_muted" && code !== "voice_output_device" && code !== "voice_autoplay";
    if (fallback) {
      try { await browserSpeech(monitored, signal, code); return; }
      catch { /* Keep the original failure if the browser voice also fails. */ }
    }
    if (!signal.aborted) clip.onError?.(code);
  } finally {
    clip.onPlaying?.(false);
  }
}, 8);

export function enqueueVoice(clip: Clip) {
  const text = clip.text.trim().slice(0, 1200);
  if (text && !queue.enqueue({ ...clip, text,queuedAt:performance.now() })) clip.onError?.("voice_queue_full");
}
