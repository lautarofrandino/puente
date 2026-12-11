import type { Language } from "./languages";
import { communicationRequest, readTimings, type Timings } from "./communication-client";

type Clip = {
  text: string;
  language: Language;
  voice?: string;
  token: () => Promise<string | undefined>;
  onPlaying?: (playing: boolean) => void;
  onError?: () => void;
  onTiming?: (timings: Timings) => void;
};

let context: AudioContext | undefined;
let active: AbortController | undefined;
let unlocking: Promise<void> | undefined;
let level = 1;
let gain: GainNode | undefined;
let pending: Clip[] = [];

export function outputContext() {
  return context;
}

export function setPlaybackVolume(value: number) {
  level = Math.max(0, Math.min(1, value));
  if (gain) gain.gain.value = level;
}

export async function unlockPlayback() {
  if (!window.AudioContext) return;
  if (!context) {
    context = new AudioContext();
    gain = context.createGain();
    gain.gain.value = level;
    gain.connect(context.destination);
  }
  if (context.state !== "running") {
    unlocking = context.resume();
    await unlocking;
  }
}

export function stopPlayback() {
  pending = [];
  active?.abort();
}

function browserSpeech(clip: Clip, signal: AbortSignal) {
  const speech = window.speechSynthesis;
  const voices = speech?.getVoices().filter((voice) => voice.lang.toLowerCase().split("-")[0] === clip.language);
  const voice = voices?.find((voice) => voice.voiceURI === clip.voice) ??
    voices?.find((voice) => voice.localService) ?? voices?.[0];
  if (!voice) throw new Error("No compatible browser voice.");
  return new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(clip.text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.volume = level;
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
    clip.onPlaying?.(true);
    try { if (speech.paused) speech.resume(); speech.speak(utterance); }
    catch { done(new Error("Browser voice failed.")); }
  });
}

async function playFile(clip: Clip, signal: AbortSignal) {
  const output = context;
  if (output?.state !== "running" && unlocking) {
    await Promise.race([unlocking, new Promise<void>((resolve) => setTimeout(resolve, 1500))]);
  }
  signal.throwIfAborted();
  if (!output || output.state !== "running") throw new Error("Audio output is locked.");
  const requested = performance.now();
  const response = await communicationRequest("/voice", {
    text: clip.text, language: clip.language, voice: clip.voice?.startsWith("openai:") ? clip.voice.slice(7) : undefined,
  }, clip.token, AbortSignal.any([signal, AbortSignal.timeout(8000)]));
  const bytes = await response.arrayBuffer();
  const received = performance.now();
  const decoded = await output.decodeAudioData(bytes);
  clip.onTiming?.({ ...readTimings(response.headers.get("Server-Timing")),
    speechRoundTrip: received - requested, decode: performance.now() - received });  signal.throwIfAborted();
  await new Promise<void>((resolve) => {
    const source = output.createBufferSource();
    source.buffer = decoded;
    source.connect(gain ?? output.destination);
    const stop = () => { source.stop(); };
    signal.addEventListener("abort", stop, { once: true });
    source.onended = () => {
      signal.removeEventListener("abort", stop);
      source.disconnect();
      resolve();
    };
    clip.onPlaying?.(true);
    source.start();
  });
}

async function next() {
  if (active || !pending.length) return;
  const clip = pending.shift()!;
  const controller = new AbortController();
  active = controller;
  try {
    try { await playFile(clip, controller.signal); }
    catch {
      if (!controller.signal.aborted) await browserSpeech(clip, controller.signal);
    }
  } catch {
    if (!controller.signal.aborted) clip.onError?.();
  } finally {
    clip.onPlaying?.(false);
    active = undefined;
    void next();
  }
}

export function enqueueVoice(clip: Clip) {
  const text = clip.text.trim().slice(0, 1200);
  if (!text || pending.length >= 8) return;
  pending.push({ ...clip, text });
  void next();
}
