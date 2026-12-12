"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeftRight, AudioLines, Captions, ChevronDown, Keyboard, Mic, Pause, Play, Settings2, Square, Volume2, VolumeX, X } from "lucide-react";
import { isLanguage, languages, type Language } from "../lib/languages";
import { audioSegment, communicationRequest, CommunicationError, type Timings, type TokenProvider } from "../lib/communication-client";
import { describeBrowserVoice, describeVoiceError } from "../lib/voice-errors";
import { enqueueVoice, outputContext, setPlaybackOutput, stopPlayback, supportsOutputSelection, unlockPlayback } from "../lib/playback";
import { recordSegments } from "../lib/segment-capture";
import { supportedVoices, type Preferences } from "../lib/preferences";
import { conversationControls, followsLatest, swapConversationLanguages, type ConversationState as State } from "../lib/local-conversation-controls";
import { voicePreview } from "../lib/voice-preview";
import { listen, RealtimeConnectionError } from "../lib/realtime";
import { retryAudioRequest } from "../lib/communication-client";

import { conversationOutboxPrefix, type ConversationCheckpoint, type ConversationTurn as Turn } from "../lib/conversation-checkpoint";
import { streamCheckpoint } from "../lib/stream-checkpoint";

const streamingPreview = process.env.NEXT_PUBLIC_PUENTE_STREAMING_PREVIEW !== "0";
const streamLimitMs = 12 * 60 * 1000;
const recoveryWindowMs = 24 * 60 * 60 * 1000;
type Mode = "continuous" | "turns" | "streaming";

type Side = 0 | 1;
type Participant = { language: Language; source: Language | "auto"; voice: string; rate: number; volume: number };
const other = (side: Side): Side => side === 0 ? 1 : 0;

export default function LocalConversation({ ownerId, preferences, token, onCheckpoint, onSave, onExit, t }: {
  ownerId: string; preferences: Preferences; token: TokenProvider;
  onCheckpoint: (snapshot: ConversationCheckpoint) => Promise<void>;
  onSave: (snapshot: ConversationCheckpoint) => Promise<void>;
  onExit: () => void; t: (english: string, spanish: string) => string;
}) {
  const defaults = (language: Language, source: Participant["source"]): Participant => ({
    language, source, voice: preferences.voice, rate: preferences.rate, volume: 1,
  });
  const [people, setPeople] = useState<[Participant, Participant]>(() => [
    defaults(preferences.language, preferences.source), defaults(preferences.language === "en" ? "es" : "en", "auto"),
  ]);
  const [mode, setMode] = useState<Mode>(streamingPreview ? "streaming" : "continuous");
  const [continuous, setContinuous] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamAudio, setStreamAudio] = useState(false);
  const [streamInterpreting, setStreamInterpreting] = useState(false);
  const interpretationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [streamSpeaker, setStreamSpeaker] = useState<Side>(0);
  const [headphones, setHeadphones] = useState(false);
  const [streamDraft, setStreamDraft] = useState({ source: "", translation: "" });
  const streamPlayer = useRef<HTMLAudioElement>(null);
  const streamStop = useRef<(() => Promise<void>) | null>(null);
  const [unassigned, setUnassigned] = useState("");
  const routing = useRef<((side: Side | null) => void) | null>(null);
  const currentPeople = useRef(people);
  const [state, setState] = useState<State>("ready");
  const [speaker, setSpeaker] = useState<Side>(0);
  const [consent, setConsent] = useState(false);
  const [saveConsent, setSaveConsent] = useState(false);
  const [checkpointStatus, setCheckpointStatus] = useState<"idle" | "saved" | "pending" | "final-only">("idle");
  const checkpointId = useRef<string | null>(null);
  const checkpointCallback = useRef(onCheckpoint);
  const [duration, setDuration] = useState(0);
  const endOfSession = useRef(0);
  const connectionRetry = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [subtitles, setSubtitles] = useState(preferences.captions);
  const [showOriginal, setShowOriginal] = useState(false);
  const history = useRef<HTMLOListElement>(null);
  const followHistory = useRef(true);
  const [autoplay, setAutoplay] = useState(preferences.autoplay);
  const voiceEnabled = useRef(preferences.autoplay);
  const [drafts, setDrafts] = useState<[string, string]>(["", ""]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [detected, setDetected] = useState<Partial<Record<Side, Language>>>({});
  const [notice, setNotice] = useState("");
  const [timings, setTimings] = useState<Timings>({});
  const job = useRef<AbortController | null>(null);
  const end = useRef<(() => Promise<void>) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef(0);
  const orbs = useRef<(HTMLElement | null)[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const requestedSpeaker = useRef<Side | "continuous" | "streaming">(0);
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const [settingsSide, setSettingsSide] = useState<Side>(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const previewAttempt = useRef(0);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewStatus, setPreviewStatus] = useState("");
  const [keyboard, setKeyboard] = useState(false);
  const [writer, setWriter] = useState<Side>(0);
  const [canRouteOutput, setCanRouteOutput] = useState(false);
  const [output, setOutput] = useState(preferences.outputId);
  const outputChanged = useRef(false);
  const [microphone, setMicrophone] = useState(preferences.microphoneId);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const playback = useRef(0);
  const controls = conversationControls(state, continuous || streaming, start.current !== 0);
  const capturing = state === "opening" || state === "listening" || state === "translating" || state === "reconnecting";
  const canSpeak = controls.canRecord;

  function cancelWork() {
    streamStop.current = null;
    if (interpretationTimer.current) clearTimeout(interpretationTimer.current);
    if (retryTimer.current) clearTimeout(retryTimer.current);
    routing.current?.(null);
    routing.current = null;
    job.current?.abort();
    job.current = null;
    playback.current++;
    end.current = null;
    if (timer.current) clearTimeout(timer.current);
    stopPlayback();
  }

  useEffect(() => {
    setCanRouteOutput(supportsOutputSelection());
    return () => {
      cancelWork();
      if (outputChanged.current) void setPlaybackOutput(preferences.outputId).catch(() => {});
    };
  }, [preferences.outputId]);

  useEffect(() => { checkpointCallback.current = onCheckpoint; }, [onCheckpoint]);

  function snapshot(): ConversationCheckpoint {
    checkpointId.current ??= crypto.randomUUID();
    const elapsed = start.current ? Math.round((endOfSession.current || performance.now()) - start.current) : 0;
    return { id: checkpointId.current, language: people[0].language, durationMs: Math.min(7_200_000, elapsed), segments: turns };
  }

  useEffect(() => {
    if (!start.current || controls.finished) return;
    const tick = () => setDuration(Math.floor((performance.now() - start.current) / 1000));
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [state, controls.finished]);

  useEffect(() => {
    const prefix = conversationOutboxPrefix(ownerId);
    async function recover() {
      let keys: string[];
      try { keys = Object.keys(localStorage); } catch { return; }
      for (const key of keys.filter((entry) => entry.startsWith(prefix))) {
        const serialized = localStorage.getItem(key);
        if (!serialized) continue;
        try {
          const { expiresAt, checkpoint } = JSON.parse(serialized) as { expiresAt: number; checkpoint: ConversationCheckpoint };
          if (expiresAt < Date.now()) { localStorage.removeItem(key); continue; }
          await checkpointCallback.current(checkpoint);
          if (localStorage.getItem(key) === serialized) localStorage.removeItem(key);
        } catch { /* Keep unacknowledged authorized text available for a subsequent retry. */ }
      }
    }
    void recover();
    window.addEventListener("online", recover);
    return () => window.removeEventListener("online", recover);
  }, [ownerId]);

  useEffect(() => {
    if (!saveConsent || !turns.length) return;
    const checkpoint = snapshot();
    const key = conversationOutboxPrefix(ownerId) + checkpoint.id;
    const serialized = JSON.stringify({ expiresAt: Date.now() + recoveryWindowMs, checkpoint });
    try { localStorage.setItem(key, serialized); }
    catch { /* The live RPC still saves when local storage is unavailable. */ }
    let current = true;
    void checkpointCallback.current(checkpoint).then(() => {
      try { if (localStorage.getItem(key) === serialized) localStorage.removeItem(key); } catch { /* Already saved to Supabase. */ }
      if (current) setCheckpointStatus("saved");
    }).catch((error: { code?: string }) => {
      if (current) setCheckpointStatus(error?.code === "PGRST202" ? "final-only" : "pending");
    });
    return () => { current = false; };
  }, [turns, saveConsent, ownerId]);

  function updateSaveConsent(allowed: boolean) {
    setSaveConsent(allowed);
    if (!allowed && checkpointId.current) {
      try { localStorage.removeItem(conversationOutboxPrefix(ownerId) + checkpointId.current); } catch { /* No local queue available. */ }
      setCheckpointStatus("idle");
    }
  }

  useLayoutEffect(() => {
    const list = history.current;
    if (list && followHistory.current && subtitles) list.scrollTop = list.scrollHeight;
  }, [turns, subtitles]);

  async function refreshDevices() {
    try {
      setDevices((await navigator.mediaDevices?.enumerateDevices()) ?? []);
    } catch { /* A permission prompt is only needed when starting capture. */ }
  }
  useEffect(() => { currentPeople.current = people; }, [people]);

  useEffect(() => {
    if (streamPlayer.current) {
      streamPlayer.current.muted = !autoplay || !headphones;
      streamPlayer.current.volume = preferences.translatedVolume * people[other(streamSpeaker)].volume;
    }
  }, [autoplay, headphones, people, preferences.translatedVolume, streamSpeaker]);

  function failure(error: unknown) {
    setState("error");
    setNotice(error instanceof CommunicationError && error.status === 429
      ? t("Usage limit reached. Try again later.", "Alcanzaste el límite de uso. Volvé a intentar más tarde.")
      : error instanceof DOMException && error.name === "NotAllowedError"
        ? t("Allow microphone access in your browser.", "Habilitá el micrófono en tu navegador.")
        : t("Could not process the turn. Check your microphone and connection, then retry.", "No se pudo procesar el turno. Revisá el micrófono y la conexión y volvé a intentar."));
  }

  function play(turn: Turn, after?: () => void, rest: State = "ready") {
    const listener = currentPeople.current[other(turn.side)];
    const id = ++playback.current;
    stopPlayback();
    void unlockPlayback().catch(() => {});
    if (rest !== "finished") setState("translating");
    let playbackStarted = false;
    let settled = false;
    const queuedAt = performance.now();
    const settle = () => { if (!settled) { settled = true; after?.(); } };
    enqueueVoice({
      text: turn.translation, language: turn.target, voice: listener.voice, rate: listener.rate, volume: listener.volume, token,
      onTiming: (voice) => { if (id === playback.current) setTimings((current) => ({ ...current, ...voice })); },
      onPlaying: (playing) => {
        if (id !== playback.current) { if (!playing) settle(); return; }
        if (playing) {
          if (!playbackStarted) setTimings((current) => ({ ...current, firstAudioFromQueue: performance.now() - queuedAt,
            ...(current.fragmentAt !== undefined && { firstAudioFromFragment: performance.now() - current.fragmentAt,
              audioLatencyIncludingCapture: performance.now() - current.fragmentAt + (current.audioDurationMs ?? 0) }) }));
          playbackStarted = true;
          if (rest !== "finished") setState("playing");
        } else {
          if (!after) setState((current) => current === "error" ? current : rest);
          settle();
        }
      },
      onFallback: (code) => { if (id === playback.current) setNotice(describeBrowserVoice(code, t)); },
      onError: (code) => {
        if (id === playback.current) {
          setNotice(describeVoiceError(code, t));
          if (!after && rest !== "finished") setState("error");
        }
        settle();
      },
    });
  }

  async function finishTurn() {
    const stop = end.current;
    if (!stop) return;
    end.current = null;
    if (timer.current) clearTimeout(timer.current);
    setState("translating");
    await stop();
  }

  async function runTurn(side: Side, text?: string, authorized = consent) {
    if (text ? !controls.canWrite : (!canSpeak || !authorized)) return;
    const rest = state === "paused" ? "paused" : "ready";
    cancelWork();
    const controller = new AbortController();
    job.current = controller;
    setSpeaker(side);
    setNotice("");
    setTimings({});
    const began = performance.now();
    if (!start.current) start.current = began;
    const target = people[other(side)].language;
    const origin = people[side].source;
    const active = () => !controller.signal.aborted;
    const publish = (source: string, translation: string, measured: Timings, originalLanguage?: Language) => {
      const turn = { side, source, translation, target, originalLanguage, start_ms: Math.min(7_200_000, Math.round(began - start.current)) };
      setTurns((current) => [...current, turn]);
      setTimings(measured);
      if (voiceEnabled.current) play(turn, undefined, rest);
      else setState(rest);
    };
    try {
      void unlockPlayback().catch(() => {});
      if (text) {
        setState("translating");
        const response = await communicationRequest("", { operation: "translate", source: text, language: target, identifySource: true }, token, controller.signal);
        const { translation, sourceLanguage } = await response.json();
        if (typeof translation !== "string" || !translation.trim()) throw new Error("Empty translation");
        if (active()) {
          publish(text, translation, { translationRoundTrip: performance.now() - began }, isLanguage(sourceLanguage) ? sourceLanguage : undefined);
          setDrafts((current) => side === 0 ? ["", current[1]] : [current[0], ""]);
        }
        return;
      }
      setState("opening");
      let spoke = false;
      const capture = await recordSegments(async (blob) => {
        spoke = true;
        const sent = performance.now();
        const result = await audioSegment(blob, target, token, controller.signal, "translate", origin === "auto" ? undefined : origin, undefined, () => { if (active()) setState("reconnecting"); });
        if (!active()) return;
        if (!result.source.trim() || !result.translation.trim()) throw new Error("Empty translation");
        if (isLanguage(result.sourceLanguage)) setDetected((current) => ({ ...current, [side]: result.sourceLanguage }));
        publish(result.source, result.translation, { capture: sent - began, ...result.timings }, isLanguage(result.sourceLanguage) ? result.sourceLanguage : origin === "auto" ? undefined : origin);
      }, (error) => { if (active()) failure(error); }, controller.signal, {
        context: outputContext(), deviceId: microphone, level: (level) => {
          orbs.current[side]?.style.setProperty("--mic-level", String(level));
        }, skipSilence: true,
      });
      if (!active()) return;
      end.current = async () => {
        await capture.stop();
        if (!spoke && active()) {
          setState("ready");
          setNotice(t("No speech detected. Try speaking closer to the microphone.", "No se detectó voz. Probá hablar más cerca del micrófono."));
        }
      };
      setState("listening");
      void refreshDevices();
      timer.current = setTimeout(() => void finishTurn(), 8000);
    } catch (error) {
      if (active()) failure(error);
    }
  }

  async function startContinuous(authorized = consent) {
    if (!authorized || continuous || capturing) return;
    cancelWork();
    const controller = new AbortController();
    job.current = controller;
    setNotice("");
    setTimings({});
    setUnassigned("");
    setContinuous(true);
    setState("opening");
    const began = performance.now();
    if (!start.current) start.current = began;
    void unlockPlayback().catch(() => {});
    const active = () => job.current === controller && !controller.signal.aborted;
    const fail = (error: unknown) => {
      if (!active()) return;
      cancelWork();
      setContinuous(false);
      setUnassigned("");
      failure(error);
    };
    try {
      const capture = await recordSegments(async (blob, _offset, audioDurationMs) => {
        if (!active()) return;
        const fragmentAt = performance.now();
        setState("translating");
        const [first, second] = currentPeople.current;
        const targets: [Language, Language] = [first.language, second.language];
        const spoken: [Language, Language] = [first.source === "auto" ? first.language : first.source,
          second.source === "auto" ? second.language : second.source];
        const result = await audioSegment(blob, targets[0], token, controller.signal, "translate", undefined, { languages: spoken, targets }, () => { if (active()) setState("reconnecting"); });
        if (!active()) return;
        if (!result.source.trim()) { setState("listening"); return; }
        let speaker = result.speaker;
        let translation = result.translation;
        let actualSource = isLanguage(result.sourceLanguage) ? result.sourceLanguage : undefined;
        if (speaker !== 0 && speaker !== 1) {
          setUnassigned(result.source);
          speaker = await new Promise<Side | null>((resolve) => { routing.current = resolve; });
          routing.current = null;
          if (!active()) return;
          setUnassigned("");
          if (speaker === null) { setState("listening"); return; }
          const response = await communicationRequest("", {
            operation: "translate", language: targets[other(speaker)], source: result.source, identifySource: true,
          }, token, controller.signal);
          const resolved = await response.json();
          translation = resolved.translation;
          if (isLanguage(resolved.sourceLanguage)) actualSource = resolved.sourceLanguage;
        }
        if (!active()) return;
        if (typeof translation !== "string" || !translation.trim()) {
          setNotice(t("No stable translation for this phrase.", "No se obtuvo una traducción estable para esta frase."));
          setState("listening");
          return;
        }
        setSpeaker(speaker);
        if (actualSource) setDetected((current) => ({ ...current, [speaker]: actualSource }));
        const turn = { side: speaker, source: result.source, translation, target: targets[other(speaker)],
          originalLanguage: actualSource,
          start_ms: Math.max(0, Math.min(7_200_000, Math.round(fragmentAt - audioDurationMs - start.current))) };
        setTurns((current) => [...current, turn]);
        setTimings({ ...result.timings, fragmentAt, audioDurationMs, firstSubtitleFromFragment: performance.now() - fragmentAt });
        if (voiceEnabled.current) {
          await new Promise<void>((resolve) => {
            function finish() { controller.signal.removeEventListener("abort", finish); resolve(); }
            controller.signal.addEventListener("abort", finish, { once: true });
            play(turn, finish);
          });
        }
        if (active()) setState("listening");
      }, fail, controller.signal, {
        context: outputContext(), deviceId: microphone, phrases: true, skipSilence: true,
        level: (level) => { for (const orb of orbs.current) orb?.style.setProperty("--mic-level", String(level)); },
      });
      if (!active()) return;
      end.current = capture.stop;
      setState("listening");
      void refreshDevices();
    } catch (error) { fail(error); }
  }

  async function startStreaming(authorized = consent, reconnect = false) {
    const player = streamPlayer.current;
    if (!streamingPreview || !authorized || !player || capturing || streaming) return;
    if (!window.RTCPeerConnection) {
      setMode("continuous");
      void startContinuous(true);
      return;
    }
    cancelWork();
    if (!reconnect) connectionRetry.current = false;
    const controller = new AbortController();
    job.current = controller;
    setStreaming(true);
    setStreamAudio(false);
    setStreamInterpreting(false);
    setState("opening");
    setNotice("");
    setStreamDraft({ source: "", translation: "" });
    setTimings({});
    const began = performance.now();
    if (!start.current) start.current = began;
    const startOffset = Math.min(7_200_000, Math.round(began - start.current));
    const side = streamSpeaker;
    const target = people[other(side)].language;
    const draft = { source: "", translation: "" };
    const checkpoint = streamCheckpoint();
    const origin = people[side].source;
    let segmentOffset = startOffset;
    const commit = (drained = false) => {
      const confirmed = checkpoint(draft, drained);
      if (!confirmed) return;
      const turn: Turn = { side, target, originalLanguage: origin === "auto" ? undefined : origin,
        ...confirmed, start_ms: segmentOffset };
      segmentOffset = Math.min(7_200_000, Math.round(performance.now() - start.current));
      setTurns((current) => [...current, turn]);
    };
    let frame = 0;
    let draining = false;
    let connected = false;
    let fallbackStarted = false;
    let firstSubtitle = false;
    const active = () => job.current === controller && !controller.signal.aborted;
    const fallback = (error?: unknown) => {
      if (!active() || fallbackStarted || draining) return;
      fallbackStarted = true;
      cancelWork();
      setStreaming(false);
      setStreamDraft({ source: "", translation: "" });
      if (error instanceof DOMException && error.name === "NotAllowedError") { failure(error); return; }
      setMode("continuous");
      void startContinuous(true);
      const code = error instanceof CommunicationError || error instanceof RealtimeConnectionError ? ` (HTTP ${error.status})` : "";
      setNotice(t(`Streaming unavailable${code}. Continuing by phrases.`, `Streaming no disponible${code}. Continuamos por frases.`));
    };
    controller.signal.addEventListener("abort", () => cancelAnimationFrame(frame), { once: true });
    void unlockPlayback().catch(() => {});
    try {
      const outputPlayer = player as HTMLAudioElement & { setSinkId?: (device: string) => Promise<void> };
      if (output && outputPlayer.setSinkId) {
        await outputPlayer.setSinkId(output).catch(() => {
          setNotice(t("The selected audio output is unavailable.", "La salida de audio elegida no está disponible."));
          player.muted = true;
        });
      }
      const connect = async () => {
        try {
          return await listen(async () => {
            const response = await communicationRequest("", { operation: "live", language: target }, token, controller.signal);
            const { value } = await response.json();
            if (typeof value !== "string" || !value) throw new CommunicationError("Missing translation credential.", 502);
            return value;
          }, player, (key, delta) => {
            if (!active() || draft[key].length >= 36_000) return;
            draft[key] += delta;
            if (key === "translation" && !firstSubtitle) {
              firstSubtitle = true;
              setTimings((current) => ({ ...current, firstSubtitleFromStreamStart: performance.now() - began }));
            }
            if (key === "translation") {
              setStreamInterpreting(true);
              if (interpretationTimer.current) clearTimeout(interpretationTimer.current);
              interpretationTimer.current = setTimeout(() => setStreamInterpreting(false), 650);
            }
            if (!frame) frame = requestAnimationFrame(() => {
              frame = 0;
              if (active()) { commit(); setStreamDraft(checkpoint.pending(draft)); }
            });
          }, () => {
            if (!connected || !active()) return;
            commit();
            if (connectionRetry.current) { fallback(); return; }
            connectionRetry.current = true;
            cancelWork();
            setState("reconnecting");
            retryTimer.current = setTimeout(() => void startStreaming(true, true), 400);
          }, controller.signal, {
            context: outputContext(),
            deviceId: microphone,
            level: (level) => orbs.current[side]?.style.setProperty("--mic-level", String(level)),
            audioActivity: (audible) => { if (active()) setStreamAudio(audible); },
            firstAudio: () => { if (active()) setTimings((current) => ({ ...current, firstNonSilentStreamAudio: performance.now() - began })); },
            outputBlocked: () => setNotice(t("Audio output is blocked. Enable headphones and tap Auto voice.", "La salida de audio está bloqueada. Habilitá auriculares y tocá Voz automática.")),
          });
        } catch (error) {
          if (error instanceof RealtimeConnectionError) throw new CommunicationError(error.message, error.status);
          throw error;
        }
      };
      const transport = await retryAudioRequest(connect, controller.signal, 350, () => setState("reconnecting"));
      if (!active()) return;
      connected = true;
      setSpeaker(side);
      setState("listening");
      streamStop.current = async () => {
        draining = true;
        if (timer.current) clearTimeout(timer.current);
        const drained = await transport.drain();
        if (active()) commit(drained);
      };
      timer.current = setTimeout(() => {
        const stop = streamStop.current;
        if (!active() || !stop) return;
        streamStop.current = null;
        setState("reconnecting");
        void stop().catch(() => {}).then(() => {
          if (active()) void startStreaming(true, true);
        });
      }, streamLimitMs);
    } catch (error) { fallback(error); }
  }

  async function stopStreaming(next: "paused" | "finished") {
    const expected = job.current;
    if (streamStop.current) {
      const stop = streamStop.current;
      streamStop.current = null;
      setState("translating");
      await stop().catch(() => {});
      if (job.current !== expected) return;
    } else if (streaming && state === "translating") return;
    cancelWork();
    setStreaming(false);
    setStreamDraft({ source: "", translation: "" });
    setState(next);
  }

  function switchLanguages() {
    setPeople(swapConversationLanguages);
    setDetected({});
  }

  function update(side: Side, patch: Partial<Participant>) {
    setPeople((current) => side === 0 ? [{ ...current[0], ...patch }, current[1]] : [current[0], { ...current[1], ...patch }]);
  }

  const status: Record<State, string> = {
    ready: t("Ready", "Preparado"), opening: t("Opening microphone…", "Abriendo micrófono…"),
    listening: continuous || streaming ? t("Listening", "Escuchando") : t("Listening · up to 8 seconds", "Escuchando · hasta 8 segundos"), translating: t("Interpreting…", "Interpretando…"),
    playing: t("Playing translation", "Reproduciendo traducción"), paused: t("Paused", "En pausa"),
    reconnecting: t("Reconnecting…", "Reconectando…"),
    finished: t("Conversation ended", "Conversación finalizada"), saving: t("Saving…", "Guardando…"), error: t("Action failed", "Hubo un error"),
  };

  function requestMic(side: Side) {
    if (consent) void runTurn(side);
    else {
      requestedSpeaker.current = side;
      dialog.current?.showModal();
    }
  }

  function selectMode(next: Mode) {
    if (next === mode) return;
    cancelWork();
    setContinuous(false);
    setStreaming(false);
    setStreamDraft({ source: "", translation: "" });
    setUnassigned("");
    setNotice("");
    setMode(next);
    setState("ready");
  }

  function pause() {
    if (streaming) { void stopStreaming("paused"); return; }
    cancelWork();
    setContinuous(false);
    setUnassigned("");
    setState("paused");
  }

  function closeSettings() {
    previewAttempt.current++;
    if (previewBusy) stopPlayback();
    setPreviewBusy(false);
    setPreviewStatus("");
    setSettingsOpen(false);
  }

  function previewVoice() {
    const selection = people[settingsSide];
    const attempt = ++previewAttempt.current;
    setPreviewBusy(true);
    setPreviewStatus(t("Preparing voice…", "Preparando voz…"));
    void unlockPlayback().catch(() => {});
    enqueueVoice({
      text: voicePreview[selection.language], language: selection.language, voice: selection.voice,
      rate: selection.rate, volume: selection.volume, token, allowBrowserFallback: false,
      onPlaying: (playing) => {
        if (previewAttempt.current !== attempt) return;
        if (playing) setPreviewStatus(t("Playing preview…", "Reproduciendo prueba…"));
        else { setPreviewBusy(false); setPreviewStatus((current) => current === t("Playing preview…", "Reproduciendo prueba…") ? t("Preview finished.", "Prueba finalizada.") : current); }
      },
      onError: (code) => {
        if (previewAttempt.current !== attempt) return;
        setPreviewStatus(describeVoiceError(code, t));
        setPreviewBusy(false);
      },
    });
  }

  const displayLanguage = (language: Language) => {
    try { return new Intl.DisplayNames([preferences.locale], { type: "language" }).of(language) ?? languages[language]; }
    catch { return languages[language]; }
  };
  const names = [t("You", "Vos"), t("Other person", "Otra persona")] as const;
  const configured = people[settingsSide];
  const inputDevices = devices.filter((device) => device.kind === "audioinput" && device.deviceId && device.deviceId !== "default");
  const outputDevices = devices.filter((device) => device.kind === "audiooutput" && device.deviceId && device.deviceId !== "default");
  const firstStart = mode !== "turns" && !continuous && !streaming && !controls.finished && state !== "paused";

  return <section className="connect-session connect-desk" aria-label={t("In-person conversation", "Conversación en persona")}>
    {streamingPreview && <audio ref={streamPlayer} playsInline hidden />}
    <div className="connect-language-pair" aria-label={t("Reception languages", "Idiomas de recepción")}>
      {([0, 1] as const).map((side) => <div key={side}>
        {side === 1 && <button className="quiet connect-icon" title={t("Swap languages", "Intercambiar idiomas")}
          aria-label={t("Swap languages", "Intercambiar idiomas")} disabled={!controls.canConfigureLanguage} onClick={switchLanguages}><ArrowLeftRight size={18} /></button>}
        <label className="connect-language">
          <select aria-label={side === 0 ? t("Your reception language", "Tu idioma de recepción") : t("Other participant's reception language", "Idioma de recepción de la otra persona")}
            value={people[side].language} disabled={!controls.canConfigureLanguage} onChange={(event) => update(side, { language: event.target.value as Language })}>
            {Object.keys(languages).map((code) => <option key={code} value={code}>{displayLanguage(code as Language)}</option>)}
          </select><ChevronDown aria-hidden="true" size={14} />
        </label>
      </div>)}
    </div>
    {!controls.finished && <div className="connect-mode-row">
        <label className="connect-toolbar-mode connect-primary-mode" title={t("Conversation mode", "Modalidad de conversación")}>
          <AudioLines size={17} aria-hidden="true" /><select aria-label={t("Conversation mode", "Modalidad de conversación")} value={mode}
            onChange={(event) => selectMode(event.target.value as Mode)}>
            <option value="turns">{t("By turns", "Por turnos")}</option><option value="continuous">{t("Live by phrases", "En vivo por frases")}</option>
            {streamingPreview && <option value="streaming">{t("Streaming (preview)", "Interpretación continua (prueba)")}</option>}
          </select>
        </label>
    </div>}
    <dialog ref={dialog} className="connect-dialog" aria-labelledby="connect-mic-consent">
      <h2 id="connect-mic-consent">{t("Translate your voices?", "¿Traducir sus voces?")}</h2>
      <p>{t("With both participants’ permission, PUENTE sends short audio clips for translation. Saving the text requires separate consent.", "Con permiso de ambas personas, PUENTE envía fragmentos de audio para traducirlos. Guardar el texto requiere otro consentimiento.")}</p>
      {mode === "streaming" && <label className="check"><input type="checkbox" checked={headphones} onChange={(event) => {
        setHeadphones(event.target.checked); setAutoplay(event.target.checked); voiceEnabled.current = event.target.checked;
      }} />{t("I’m using headphones and want to hear the translation", "Estoy usando auriculares y quiero escuchar la traducción")}</label>}
      <div className="actions"><button onClick={() => dialog.current?.close()}>{t("Cancel", "Cancelar")}</button>
        <button className="primary" onClick={() => {
          dialog.current?.close();
          setConsent(true);
          if (requestedSpeaker.current === "streaming") void startStreaming(true);
          else if (requestedSpeaker.current === "continuous") void startContinuous(true);
          else void runTurn(requestedSpeaker.current, undefined, true);
        }}>{t("We agree · start microphone", "Aceptamos · activar micrófono")}</button></div>
    </dialog>
    <div className="connect-voice-stage">
      {([0, 1] as const).map((side) => {
        const listening = state === "listening" && (continuous || speaker === side);
        const label = listening ? t("Translate turn", "Traducir turno") : t("Start microphone", "Activar micrófono");
        return <section className="connect-voice-space" data-listening={listening} key={side} aria-label={names[side]}>
          {mode === "turns" && !controls.finished ? <button ref={(node) => { orbs.current[side] = node; }}
            className="connect-orb" type="button" disabled={!canSpeak && !listening} title={label}
            aria-label={`${label} · ${names[side]}`} onClick={() => listening ? void finishTurn() : requestMic(side)}>
            {listening ? <Square size={23} /> : <Mic size={25} />}
          </button> : <span ref={(node) => { orbs.current[side] = node; }} className="connect-orb" aria-hidden="true"><AudioLines size={26} /></span>}
          <div><h2>{names[side]}</h2><small>{displayLanguage(people[side].language)}</small></div>
          {mode === "turns" && !controls.finished && <small>{listening ? t("Listening", "Escuchando")
            : canSpeak ? t("Tap to speak", "Tocá para hablar") : t("Waiting", "En espera")}</small>}
        </section>;
      })}
      <div className="connect-stage-center">
        {firstStart ? <button className="primary connect-live-start" onClick={() => {
          if (consent) { if (mode === "streaming") void startStreaming(); else void startContinuous(); }
          else { requestedSpeaker.current = mode === "streaming" ? "streaming" : "continuous"; dialog.current?.showModal(); }
        }}><Mic size={17} />{t("Start conversation", "Iniciar conversación")}</button>
          : <span className="connect-status" role="status" data-state={state}>{unassigned ? t("Choose who spoke", "Elegí quién habló") : streaming && state === "listening" && streamAudio ? status.playing : streaming && state === "listening" && streamInterpreting ? status.translating : status[state]}</span>}
        {mode === "streaming" && !controls.finished && <>
          {!streaming && <label className="connect-stream-direction">{t("Who speaks?", "¿Quién habla?")}<select value={streamSpeaker}
            onChange={(event) => setStreamSpeaker(Number(event.target.value) as Side)}>
            <option value={0}>{names[0]}</option><option value={1}>{names[1]}</option>
          </select></label>}
          <small>{t("One speaker at a time", "Una persona habla a la vez")}</small>
        </>}
        {mode === "continuous" && !controls.finished && <small>{t("By phrases · microphone pauses for playback", "Por frases · el micrófono pausa durante la reproducción")}</small>}
      </div>
    </div>

    {streaming && (streamDraft.source || streamDraft.translation) && <div className="connect-transcript connect-stream-caption stack" aria-label={t("Streaming captions", "Subtítulos en curso")}>
      <small>{t("In progress", "En curso")} · {names[streamSpeaker]} → {displayLanguage(people[other(streamSpeaker)].language)}</small>
      {subtitles && <><p lang={people[other(streamSpeaker)].language}>{streamDraft.translation}</p>
        {showOriginal && <p className="connect-original">{streamDraft.source}</p>}</>}
    </div>}
    <section className="connect-transcript" aria-label={t("Conversation history", "Historial de conversación")}>
      <div className="connect-transcript-heading"><h2>{t("Conversation", "Conversación")}</h2>
        {!subtitles && <small>{t("Captions off", "Subtítulos desactivados")}</small>}</div>
      {turns.length ? <ol ref={history} className="connect-transcript-list" tabIndex={0}
        aria-label={t("Conversation turns", "Intervenciones de la conversación")}
        onScroll={(event) => { const list = event.currentTarget; followHistory.current = followsLatest(list.scrollTop, list.clientHeight, list.scrollHeight); }}>
        {turns.map((turn, index) => {
          const seconds = Math.floor(turn.start_ms / 1000);
          const stamp = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
          return <li key={index} className="connect-transcript-turn">
            <div className="connect-transcript-meta">
              <strong>{names[turn.side]}</strong><small>{turn.originalLanguage ? displayLanguage(turn.originalLanguage) : t("Language undetected", "Idioma sin detectar")}
                <span aria-hidden="true"> → </span>{displayLanguage(turn.target)}</small>
              <small className="connect-timestamp">{stamp}</small>
              <button type="button" className="quiet connect-icon" aria-label={t("Play translation", "Reproducir traducción")}
                title={!controls.canReplay ? t("Pause the conversation to replay", "Pausá la conversación para repetir el audio") : t("Play translation", "Reproducir traducción")}
                disabled={!controls.canReplay} onClick={() => play(turn, undefined, controls.finished ? "finished" : state === "paused" ? "paused" : "ready")}><Volume2 size={16} /></button>
            </div>
            {subtitles && <p className="connect-translated" lang={turn.target}>{turn.translation}</p>}
            {subtitles && (showOriginal
              ? <p className="connect-original" lang={turn.originalLanguage}>{turn.source}</p>
              : <details className="connect-original"><summary>{t("Original", "Original")}</summary><p lang={turn.originalLanguage}>{turn.source}</p></details>)}
          </li>;
        })}
      </ol> : <p className="connect-transcript-empty">{t("Translated turns will appear here.", "Las intervenciones traducidas aparecen acá.")}</p>}
    </section>

    {unassigned && <div className="connect-unassigned stack">
      <p>{unassigned}</p><div className="actions">
        <button onClick={() => routing.current?.(0)}>{t("I spoke", "Hablé yo")}</button>
        <button onClick={() => routing.current?.(1)}>{t("Other person spoke", "Habló la otra persona")}</button>
        <button className="quiet" onClick={() => routing.current?.(null)}>{t("Skip phrase", "Omitir frase")}</button>
      </div>
    </div>}
    <div className="connect-recording-meta">
      {duration > 0 && <time aria-label={t("Session duration", "Duración de sesión")}>{Math.floor(duration / 60)}:{String(duration % 60).padStart(2, "0")}</time>}
      {!controls.finished && <label className="check"><input type="checkbox" checked={saveConsent}
        onChange={(event) => updateSaveConsent(event.target.checked)} />{t("We both agree to save this conversation", "Ambas personas autorizamos guardar la conversación")}</label>}
      {saveConsent && checkpointStatus !== "idle" && <small role="status">{checkpointStatus === "saved"
        ? t("Saved in Memory", "Guardada en Memoria") : checkpointStatus === "final-only"
          ? t("Progressive saving requires a migration. You can save at the end.", "Falta la migración de guardado progresivo. Podés guardar al finalizar.")
          : t("Save pending", "Guardado pendiente")}</small>}
    </div>
    {notice && <p role="status" className="notice">{notice}</p>}
    {keyboard && !controls.finished && <form className="connect-inline-composer" onSubmit={(event) => {
      event.preventDefault();
      const text = drafts[writer].trim();
      if (text) void runTurn(writer, text);
    }}>
      <select aria-label={t("Who is writing?", "¿Quién escribe?")} value={writer} onChange={(event) => setWriter(Number(event.target.value) as Side)}>
        <option value={0}>{names[0]}</option><option value={1}>{names[1]}</option>
      </select>
      <input autoFocus required aria-label={t("Write a message", "Escribí un mensaje")} placeholder={t("Write a message", "Escribí un mensaje")}
        maxLength={1200} disabled={!controls.canWrite} value={drafts[writer]} onChange={(event) => {
          const text = event.target.value;
          setDrafts((current) => writer === 0 ? [text, current[1]] : [current[0], text]);
        }} />
      <button type="submit" className="primary" disabled={!controls.canWrite || !drafts[writer].trim()}>{t("Translate", "Traducir")}</button>
    </form>}

    <div className="connect-interaction-bar" role="group" aria-label={t("Conversation controls", "Controles de conversación")}>
      {!controls.finished && <button className="quiet" aria-pressed={autoplay} title={autoplay ? t("Mute automatic voice", "Silenciar voz automática") : t("Enable automatic voice", "Activar voz automática")}
        onClick={() => {
          voiceEnabled.current = !autoplay;
          setAutoplay(!autoplay);
          if (!autoplay) {
            void unlockPlayback().catch(() => {});
            if (streaming && headphones) void streamPlayer.current?.play().catch(() => {});
          }
          else stopPlayback();
        }}>{autoplay ? <Volume2 size={17} /> : <VolumeX size={17} />}{t("Auto voice", "Voz automática")}</button>}
      <button className="quiet" aria-pressed={subtitles} title={subtitles ? t("Hide captions", "Ocultar subtítulos") : t("Show captions", "Mostrar subtítulos")}
        onClick={() => setSubtitles(!subtitles)}><Captions size={18} />{t("Captions", "Subtítulos")}</button>
      {!controls.finished && <>
        <button className="quiet" aria-expanded={keyboard} title={t("Open or close the text composer", "Abrir o cerrar el campo de escritura")}
          onClick={() => {
            if (!keyboard && controls.canPause) pause();
            setKeyboard(!keyboard);
          }}><Keyboard size={18} />{t("Write", "Escribir")}</button>
        <button className="quiet" aria-expanded={settingsOpen} title={t("Conversation settings", "Ajustes de conversación")} onClick={() => {
          if (controls.canPause) pause();
          void refreshDevices();
          setSettingsOpen(true);
          settingsDialog.current?.showModal();
        }}><Settings2 size={18} />{t("Settings", "Ajustes")}</button>
        {controls.canPause && <button className="quiet" onClick={pause}><Pause size={16} />{t("Pause", "Pausar")}</button>}
        {state === "paused" && <button className="quiet" onClick={() => {
          if (mode === "streaming" && consent) void startStreaming();
          else if (mode === "continuous" && consent) void startContinuous();
          else setState("ready");
        }}><Play size={16} />{t("Resume", "Reanudar")}</button>}
        {controls.canEnd && <button className="quiet" onClick={() => {
          setKeyboard(false);
          endOfSession.current = performance.now();
          if (streaming) void stopStreaming("finished");
          else { cancelWork(); setContinuous(false); setUnassigned(""); setState("finished"); }
        }}><Square size={15} />{t("End", "Finalizar")}</button>}
      </>}
    </div>

    <dialog className="connect-dialog connect-conversation-settings" ref={settingsDialog} aria-labelledby="connect-settings-title" onClose={closeSettings}>
      <div className="section-title"><h2 id="connect-settings-title">{t("Conversation settings", "Ajustes de conversación")}</h2>
        <button className="quiet connect-icon" aria-label={t("Close settings", "Cerrar ajustes")} onClick={() => settingsDialog.current?.close()}><X size={18} /></button></div>
      <div className="stack">
        <label>{t("Participant", "Participante")}<select value={settingsSide} onChange={(event) => {
          if (previewBusy) { previewAttempt.current++; stopPlayback(); setPreviewBusy(false); }
          setPreviewStatus("");
          setSettingsSide(Number(event.target.value) as Side);
        }}><option value={0}>{names[0]}</option><option value={1}>{names[1]}</option></select></label>
        <label>{t("Speaking language", "Idioma hablado")}<select value={configured.source} onChange={(event) => update(settingsSide, { source: event.target.value as Participant["source"] })}>
          <option value="auto">{t("Detect automatically", "Detectar automáticamente")}</option>
          {Object.keys(languages).map((code) => <option key={code} value={code}>{displayLanguage(code as Language)}</option>)}
        </select></label>
        {configured.source === "auto" && detected[settingsSide] && <small>{t("Last detected", "Último detectado")} · {displayLanguage(detected[settingsSide])}</small>}
        <label>{t("Receive in", "Recibir en")}<select value={configured.language} onChange={(event) => update(settingsSide, { language: event.target.value as Language })}>
          {Object.keys(languages).map((code) => <option key={code} value={code}>{displayLanguage(code as Language)}</option>)}
        </select></label>
        <label>{t("Voice", "Voz")}<select value={configured.voice} onChange={(event) => update(settingsSide, { voice: event.target.value })}>
          {supportedVoices.map((voice) => <option key={voice} value={`openai:${voice}`}>{voice}</option>)}
        </select></label>
        <div><button disabled={previewBusy} onClick={previewVoice}><Volume2 size={16} />{t("Test voice", "Probar voz")}</button></div>
        {previewStatus && <small role="status">{previewStatus}</small>}
        <label>{t("Volume", "Volumen")} · {Math.round(configured.volume * preferences.translatedVolume * 100)}%<input type="range" min="0" max="1" step=".05" value={configured.volume} onChange={(event) => update(settingsSide, { volume: +event.target.value })} /></label>
        <label>{t("Speed", "Velocidad")} · {configured.rate.toFixed(1)}×<input type="range" min=".7" max="1.4" step=".1" value={configured.rate} onChange={(event) => update(settingsSide, { rate: +event.target.value })} /></label>
        <label>{t("Microphone", "Micrófono")}<select value={microphone} onChange={(event) => setMicrophone(event.target.value)}>
          <option value="">{t("System default", "Predeterminado del sistema")}</option>
          {microphone && !inputDevices.some((device) => device.deviceId === microphone) && <option value={microphone}>{t("Saved microphone", "Micrófono guardado")}</option>}
          {inputDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t("Microphone", "Micrófono")} ${index + 1}`}</option>)}
        </select></label>
        {canRouteOutput ? <label>{t("Audio output", "Salida de audio")}<select value={output} onChange={(event) => {
          const next = event.target.value;
          void setPlaybackOutput(next).then(() => {
            setOutput(next);
            outputChanged.current = next !== preferences.outputId;
          }).catch(() => setPreviewStatus(describeVoiceError("voice_output_device", t)));
        }}>
          <option value="">{t("System default", "Predeterminada del sistema")}</option>
          {output && !outputDevices.some((device) => device.deviceId === output) && <option value={output}>{t("Saved output", "Salida guardada")}</option>}
          {outputDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t("Output", "Salida")} ${index + 1}`}</option>)}
        </select></label> : <small>{t("Audio uses the system output in this browser.", "Este navegador usa la salida de audio del sistema.")}</small>}
        {mode === "streaming" && <label className="check"><input type="checkbox" checked={headphones} onChange={(event) => setHeadphones(event.target.checked)} />
          {t("Enable streaming audio with headphones", "Habilitar audio de streaming con auriculares")}</label>}
        <label className="check"><input type="checkbox" checked={showOriginal} onChange={(event) => setShowOriginal(event.target.checked)} />{t("Always show original text", "Mostrar siempre el texto original")}</label>
      </div>
    </dialog>

    {controls.finished && <section className="connect-transcript stack">
      {turns.length > 0 && <label className="check"><input type="checkbox" checked={saveConsent} disabled={state === "saving"} onChange={(event) => updateSaveConsent(event.target.checked)} />{t("We both agree to save the text in Memory.", "Ambas personas aceptamos guardar el texto en Memoria.")}</label>}
      <div className="actions">
        {turns.length > 0 && <button className="primary" disabled={!saveConsent || state === "saving"} onClick={() => {
          setState("saving");
          const checkpoint = snapshot();
          void onSave(checkpoint).then(() => {
            try { localStorage.removeItem(conversationOutboxPrefix(ownerId) + checkpoint.id); } catch { /* Already saved to Supabase. */ }
          }).catch(() => {
            setNotice(t("Could not save. The conversation is still here.", "No se pudo guardar. La conversación sigue acá."));
            setState("finished");
          });
        }}>{t("Save to Memory", "Guardar en Memoria")}</button>}
        <button disabled={state === "saving"} onClick={() => { cancelWork(); onExit(); }}>{checkpointStatus === "saved" ? t("Back to Connect", "Volver a Conectar") : t("Exit", "Salir")}</button>
      </div>
    </section>}
    {process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_PUENTE_AUDIO_DIAGNOSTICS === "1" && Object.keys(timings).some((stage) => stage !== "fragmentAt") && <details className="connect-audio-debug"><summary>{t("Audio diagnostics", "Diagnóstico de audio")}</summary>
      <ul>{Object.entries(timings).filter(([stage]) => stage !== "fragmentAt").map(([stage, ms]) => <li key={stage}>{stage} · {Math.round(ms)} ms</li>)}</ul>
    </details>}
  </section>;
}
