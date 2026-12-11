"use client";

import { useEffect, useRef, useState } from "react";
import { createClient, type Session as AuthSession } from "@supabase/supabase-js";
import { isLanguage, languages, memoryFields, type Language, type Notes, type Session, type SessionKind } from "../lib/languages";
import { listen } from "../lib/realtime";
import { recordSegments } from "../lib/segment-capture";
import { setOriginalVolume } from "../lib/audio-capture";
import { audioSegment, communicationRequest, CommunicationError } from "../lib/communication-client";
import { persistMemory } from "../lib/memory-adapter";
import { enqueueVoice, outputContext, setPlaybackVolume, stopPlayback, unlockPlayback } from "../lib/playback";
import { ensureGuestSession } from "../lib/guest-auth";
import { BuildRoom } from "./build-room";
import { ArrowRight, AudioLines, BookOpen, Headphones, House, Languages, MessageCircle, Settings, Sparkles, Users } from "lucide-react";

const navigation = [
  ["home", "Home", "Inicio", House],
  ["live", "Listen", "Escuchar", Headphones],
  ["build", "Build", "Equipo", Users],
  ["connect", "Connect", "Conectar", MessageCircle],
  ["memory", "Memory", "Memoria", BookOpen],
  ["assistant", "Assistant", "Asistente", Sparkles],
  ["settings", "Settings", "Ajustes", Settings],
] as const;

type View = typeof navigation[number][0];

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const db = url && key ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } }) : null;
const columns = "id, created_at, language, source, translation, notes";
const categorizedColumns = `${columns}, kind`;
const blank = { source: "", translation: "" };
type Segment = typeof blank & { start_ms: number };

export default function Puente() {
  const [es, setEs] = useState(false);
  const t = (en: string, spanish: string) => es ? spanish : en;
  const [view, setView] = useState<View>("home");
  const [auth, setAuth] = useState<AuthSession | null>(null);
  const [guestStatus, setGuestStatus] = useState<"loading" | "ready" | "error" | "disabled">("loading");
  const [guestRetry, retryGuest] = useState(0);
  const [language, setLanguage] = useState<Language>("en");
  const [mode, setMode] = useState<"mic" | "text">("mic");
  const [consent, setConsent] = useState(false);
  const [audioOn, setAudioOn] = useState(false);
  const [volume, setVolume] = useState(1);
  const [originalVolume, setOriginalLevel] = useState(0);
  const [voicePreference, setVoicePreference] = useState("openai:coral");
  const audioEnabled = useRef(false);
  const [processing, setProcessing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const elapsedCaptureMs = useRef(0);
  const [detected, setDetected] = useState("");
  const [outputIssue, setOutputIssue] = useState(false);
  const [voicePlaying, setVoicePlaying] = useState(false);
  const pausedByUser = useRef(false);
  const acceptingSpeech = useRef(false);
  const meter = useRef<HTMLSpanElement>(null);
  const draftTick = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [segmented, setSegmented] = useState(false);
  const [status, setStatus] = useState<"idle" | "connecting" | "listening" | "paused" | "recovering" | "finishing">("idle");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState(blank);
  const [history, setHistory] = useState<Session[]>([]);
  const [selected, setSelected] = useState<Session | null>(null);
  const [question, setQuestion] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<SessionKind | "all">("all");
  const [answer, setAnswer] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const panel = useRef<HTMLElement>(null);
  const data = useRef(blank);
  const draftId = useRef<string | null>(null);
  const segments = useRef(new Map<number, Segment>());
  const liveStarted = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const capture = useRef<{ stop: () => Promise<void>; pause: (value: boolean) => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = status !== "idle";

  useEffect(() => {
    const preferredVoice = localStorage.getItem("puente-voice") === "on";
    audioEnabled.current = preferredVoice;
    setAudioOn(preferredVoice);
    const savedVolume = localStorage.getItem("puente-volume");
    const initialVolume = savedVolume === null ? 1 : Math.max(0, Math.min(1, Number(savedVolume) || 0));
    setVolume(initialVolume);
    setVoicePreference(localStorage.getItem("puente-voice-uri") ?? "openai:coral");
    setPlaybackVolume(initialVolume);
    if (audio.current) audio.current.volume = initialVolume;
    setSegmented(localStorage.getItem("puente-segment-fallback") === "on");
    const interfaceLocale = localStorage.getItem("puente-interface-language");
    const translationLocale = localStorage.getItem("puente-translation-language");
    const browserLanguages = (navigator.languages?.length ? navigator.languages : [navigator.language])
      .map((locale) => locale.toLowerCase().split("-")[0]);
    const detectedInterface = browserLanguages.find((locale) => locale === "en" || locale === "es");
    setEs((interfaceLocale ?? detectedInterface) === "es");
    const detectedTranslation = browserLanguages.find(isLanguage);
    if (isLanguage(translationLocale)) setLanguage(translationLocale);
    else if (detectedTranslation) setLanguage(detectedTranslation);
    const invite = new URLSearchParams(location.search);
    if (invite.has("connect")) setView("connect");
    else if (invite.has("room")) setView("build");
    else if (invite.has("session")) setView("memory");
    if (!db) return;
    const { data: { subscription } } = db.auth.onAuthStateChange((_, session) => {
      setAuth(session);
      if (!session) {
        abort.current?.abort();
        capture.current = null;
        setConsent(false);
        stopPlayback();
        if (timer.current) clearTimeout(timer.current);
        setStatus("idle");
        setHistory([]);
        setSelected(null);
        setAnswer("");
        setQuestion("");
        data.current = blank;
        setDraft(blank);
        draftId.current = null;
        segments.current.clear();
      }
    });
    return () => {
      subscription.unsubscribe();
      abort.current?.abort();
      if (timer.current) clearTimeout(timer.current);
      if (draftTick.current) clearTimeout(draftTick.current);
      stopPlayback();
    };
  }, []);

  useEffect(() => {
    if (!db) return;
    let mounted = true;
    void ensureGuestSession(db).then((session) => {
      if (mounted) {
        setAuth(session);
        setGuestStatus("ready");
      }
    }).catch((error: { code?: string }) => {
      if (mounted) setGuestStatus(error?.code === "anonymous_provider_disabled" ? "disabled" : "error");
    });
    return () => { mounted = false; };
  }, [guestRetry]);

  useEffect(() => {
    document.documentElement.lang = es ? "es" : "en";
  }, [es]);

  useEffect(() => {
    if (!db || !auth || !["home", "memory", "assistant"].includes(view)) return;
    let cancelled = false;
    const historyQuery = (fields: string) => db.from("puente_sessions").select(fields)
      .order("created_at", { ascending: false }).limit(100);
    void (async () => {
      const first = await historyQuery(categorizedColumns);
      const { data, error } = first.error?.code === "42703" ? await historyQuery(columns) : first;
      if (cancelled) return;
      if (error) setMessage(es ? "No se pudo cargar el historial." : "Could not load your history.");
      else setHistory(data as unknown as Session[]);
    })();
    return () => { cancelled = true; };
  }, [auth, view, es]);

  useEffect(() => {
    if (!db || !auth || view !== "memory") return;
    const id = new URLSearchParams(location.search).get("session");
    if (!id || !/^[a-f0-9-]{36}$/i.test(id)) return;
    let current = true;
    void db.from("puente_sessions").select(columns).eq("id", id).maybeSingle().then(({ data }) => {
      if (!current || new URLSearchParams(location.search).get("session") !== id) return;
      if (data) setSelected((selected) => selected?.id === id ? selected : data as Session);
      else setMessage(es ? "Esta sesión no está disponible." : "This session is unavailable.");
    });
    return () => { current = false; };
  }, [auth, view, es]);

  function memoryAddress(id?: string) {
    const address = new URL(location.href);
    if (id) {
      address.searchParams.delete("room");
      address.searchParams.delete("connect");
      address.searchParams.set("session", id);
    } else address.searchParams.delete("session");
    window.history.replaceState(window.history.state, "", address);
  }

  useEffect(() => {
    if (status !== "listening") return;
    const started = performance.now();
    const tick = () => setElapsedSeconds(Math.floor((elapsedCaptureMs.current + performance.now() - started) / 1000));
    tick();
    const timer = window.setInterval(tick, 250);
    return () => {
      clearInterval(timer);
      elapsedCaptureMs.current += performance.now() - started;
      setElapsedSeconds(Math.floor(elapsedCaptureMs.current / 1000));
    };
  }, [status]);

  async function readSavedSession(id: string) {
    if (!db) throw new Error("Database unavailable.");
    const query = (fields: string) => db.from("puente_sessions").select(fields).eq("id", id).single();
    const first = await query(categorizedColumns);
    const { data, error } = first.error?.code === "42703" ? await query(columns) : first;
    if (error) throw error;
    return data as unknown as Session;
  }

  function setTranscript(value: typeof blank, batched = false) {
    data.current = value;
    if (batched) {
      if (!draftTick.current) draftTick.current = setTimeout(() => {
        draftTick.current = null;
        setDraft(data.current);
      }, 100);
    } else {
      if (draftTick.current) clearTimeout(draftTick.current);
      draftTick.current = null;
      setDraft(value);
    }
  }

  function setMicLevel(level: number) {
    meter.current?.style.setProperty("--mic-level", String(level));
  }

  function queueSpeech(text: string, forCapture = false) {
    enqueueVoice({
      text, language, voice: localStorage.getItem("puente-voice-uri") ?? undefined,
      token: async () => (await db?.auth.getSession())?.data.session?.access_token,
      onPlaying: (playing) => {
        setVoicePlaying(playing);
        if (forCapture && acceptingSpeech.current) capture.current?.pause(playing || pausedByUser.current);
      },
      onError: () => setOutputIssue(true),
    });
  }

  function testVoice(text: string) {
    stopPlayback();
    setOutputIssue(false);
    void unlockPlayback().catch(() => {});
    queueSpeech(text, Boolean(capture.current));
  }

  function resetDraft() {
    draftId.current = null;
    segments.current.clear();
    setTranscript(blank);
  }

  async function perform(work: () => Promise<void>) {
    setMessage("");
    setBusy(true);
    try { await work(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  }

  const token = async () => (await db?.auth.getSession())?.data.session?.access_token;

  async function ai<T>(operation: string, payload: object, signal?: AbortSignal): Promise<T> {
    return (await communicationRequest("", { operation, ...payload }, token, signal)).json();
  }

  async function summarize(session: Session) {
    const { notes } = await ai<{ notes: Notes }>("summarize", { id: session.id });
    setSelected((current) => current?.id === session.id ? { ...current, notes } : current);
    setHistory((items) => items.map((item) => item.id === session.id ? { ...item, notes } : item));
  }

  async function save() {
    if (!db) return;
    const transcript = data.current;
    if (!transcript.source.trim() && !transcript.translation.trim()) {
      throw new Error(t("No speech was captured.", "No se capturó voz."));
    }
    const id = draftId.current ?? (draftId.current = crypto.randomUUID());
    const recorded = Array.from(segments.current.values()).sort((a, b) => a.start_ms - b.start_ms);
    const { error } = await persistMemory(db, { id, language, ...transcript,
      segments: recorded.length ? recorded : [{ start_ms: 0, ...transcript }],
    });
    if (error) throw new Error(t("Could not save. You can retry.", "No se pudo guardar. Podés reintentar."));
    const session = await readSavedSession(id);
    showSavedSession(session);
    resetDraft();
    await summarize(session);
  }

  function showSavedSession(session: Session) {
    setHistory((items) => [session, ...items.filter((item) => item.id !== session.id)]);
    openSession(session);
  }

  async function saveRoomConversation(roomId: string, roomLanguage: Language, recorded: Segment[]) {
    if (!db || !recorded.length) return;
    const id = crypto.randomUUID();
    const source = recorded.map((segment) => segment.source).join("\n");
    const translation = recorded.map((segment) => segment.translation).join("\n");
    const { error } = await persistMemory(db, { roomId, id, language: roomLanguage, source, translation, segments: recorded });
    if (error) throw new Error(t("Could not save this conversation.", "No se pudo guardar esta conversación."));
    const session = await readSavedSession(id);
    showSavedSession(session);
    await perform(() => summarize(session));
  }

  async function finish(warning?: string) {
    acceptingSpeech.current = false;
    setOriginalLevel(0);
    setOriginalVolume(0);
    stopPlayback();
    audio.current?.pause();
    const end = capture.current;
    if (!end) return;
    capture.current = null;
    if (timer.current) clearTimeout(timer.current);
    setStatus("finishing");
    await perform(async () => {
      try { await end.stop(); }
      finally {
        abort.current?.abort();
        setStatus("idle");
      }
      await save();
      if (warning) setMessage(warning);
    });
  }

  async function start() {
    if (!audio.current || !consent) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage(t("Microphone unavailable. Use text mode.", "Micrófono no disponible. Usá el modo texto."));
      return;
    }
    setMessage("");
    stopPlayback();
    void unlockPlayback().catch(() => {});
    acceptingSpeech.current = true;
    pausedByUser.current = false;
    setOutputIssue(false);
    resetDraft();
    setDetected("");
    setOriginalLevel(0);
    elapsedCaptureMs.current = 0;
    setElapsedSeconds(0);
    setProcessing(false);
    setStatus("connecting");
    liveStarted.current = Date.now();
    const controller = new AbortController();
    abort.current = controller;
    let fallback = segmented || !window.RTCPeerConnection;
    const beginSegments = (offset = 0) => recordSegments(
        async (blob, start_ms) => {
          setProcessing(true);
          try {
            const { source, translation, sourceLanguage } = await audioSegment(blob, language, token, controller.signal);
            if (controller.signal.aborted || !source.trim()) return;
            if (sourceLanguage) setDetected(sourceLanguage);
            if (audioEnabled.current && acceptingSpeech.current && translation) queueSpeech(translation, true);
            const current = data.current;
            const timestamp = Math.min(7_200_000, offset + start_ms);
            segments.current.set(timestamp, { start_ms: timestamp, source, translation });
            setTranscript({
              source: [current.source, source].filter(Boolean).join("\n"),
              translation: [current.translation, translation].filter(Boolean).join("\n"),
            });
          } finally {
            setProcessing(false);
          }
        },
        (error) => {
          const warning = error instanceof CommunicationError && error.status === 429
            ? t("Audio translation limit reached.", "Alcanzaste el límite de traducción de audio.")
            : t("Audio processing interrupted.", "Se interrumpió el procesamiento de audio.");
          if ((data.current.source || data.current.translation) && capture.current) void finish(warning);
          else {
            setMessage(warning);
            capture.current = null;
            if (timer.current) clearTimeout(timer.current);
            setStatus("idle");
          }
        },
        controller.signal, { context: outputContext(), level: setMicLevel, skipSilence: true, monitor: true },
      );
    try {
      const rtc = new AbortController();
      let reconnecting = false;
      capture.current = fallback ? await beginSegments() : await listen(
        async () => (await ai<{ value: string }>("live", { language }, controller.signal)).value,
        audio.current,
        (side, delta, elapsedMs) => {
          const current = data.current[side];
          const fragment = delta.slice(0, 90_000 - current.length);
          const elapsed = Math.min(7_200_000, Math.max(0, elapsedMs ?? (Date.now() - liveStarted.current)));
          const start_ms = Math.floor(elapsed / 15_000) * 15_000;
          if (fragment) {
            const segment = segments.current.get(start_ms) ?? { start_ms, ...blank };
            segments.current.set(start_ms, { ...segment, [side]: segment[side] + fragment });
            setTranscript({ ...data.current, [side]: current + fragment }, true);
          }
          if (current.length + delta.length >= 90_000) void finish();
        },
        () => {
          if (reconnecting) return;
          const previous = capture.current;
          if (!previous) { rtc.abort(); return; }
          reconnecting = true;
          rtc.abort();
          localStorage.setItem("puente-segment-fallback", "on");
          setSegmented(true);
          setStatus("recovering");
          setMessage(t("Realtime disconnected. Reconnecting with segments…", "Se cortó Realtime. Reconectando por segmentos…"));
          void beginSegments(Date.now() - liveStarted.current).then((recovered) => {
            if (controller.signal.aborted || capture.current !== previous) {
              void recovered.stop();
              return;
            }
            capture.current = recovered;
            setOriginalLevel(0);
            recovered.pause(pausedByUser.current);
            setStatus(pausedByUser.current ? "paused" : "listening");
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void finish(), 150_000);
            setMessage(t("Recovered with segment captions.", "La escucha continúa por segmentos."));
          }).catch(() => {
            if (capture.current === previous) void finish(t("Connection lost. Captions already received were preserved.", "Se perdió la conexión. Se conservaron los subtítulos recibidos."));
          });
        },
        AbortSignal.any([controller.signal, rtc.signal]),
        { context: outputContext(), level: setMicLevel, monitor: true, outputBlocked: () => {
          if (audioEnabled.current) setOutputIssue(true);
        } },
      ).catch(async (error) => {
        const denied = error instanceof DOMException && ["NotAllowedError", "NotFoundError", "NotReadableError"].includes(error.name);
        if (controller.signal.aborted || denied) throw error;
        fallback = true;
        localStorage.setItem("puente-segment-fallback", "on");
        setSegmented(true);
        setMessage(t("Realtime unavailable. Listening in segments.", "Realtime no está disponible. Escuchando por segmentos."));
        return beginSegments();
      });
      if (fallback) setSegmented(true);
      setConsent(false);
      setStatus("listening");
      timer.current = setTimeout(() => void finish(), fallback ? 150_000 : 30 * 60_000);
    } catch (error) {
      if (!controller.signal.aborted) {
        const permissionDenied = error instanceof DOMException &&
          ["NotAllowedError", "NotFoundError", "NotReadableError"].includes(error.name);
        if (!segmented && !permissionDenied) {
          setSegmented(true);
          setMessage(t("Realtime audio could not connect. Start segment captions to keep listening.", "No se pudo conectar el audio en vivo. Activá los subtítulos por segmentos para seguir escuchando."));
        } else setMessage(error instanceof Error && error.name === "Error"
          ? error.message
          : t("Could not connect. Check microphone permission or use text mode.", "No se pudo conectar. Revisá el permiso del micrófono o usá texto."));
      }
      setStatus("idle");
    }
  }

  function updateVoice(enabled: boolean) {
    audioEnabled.current = enabled;
    setAudioOn(enabled);
    localStorage.setItem("puente-voice", enabled ? "on" : "off");
    if (!enabled) stopPlayback();
    else {
      setOutputIssue(false);
      void unlockPlayback().catch(() => setOutputIssue(true));
    }
    if (audio.current) {
      audio.current.muted = !enabled;
      if (enabled && audio.current.srcObject) void audio.current.play().catch(() => setOutputIssue(true));
      if (!enabled) audio.current.pause();
    }
  }

  function updateLanguage(next: Language) {
    setLanguage(next);
    localStorage.setItem("puente-translation-language", next);
  }

  function switchView(next: View) {
    setMessage("");
    if (next !== "memory") memoryAddress();
    setView(next);
    stopPlayback();
    window.scrollTo(0, 0);
  }

  function openSession(item: Session, next: "memory" | "assistant" = "memory") {
    setSelected(item);
    setQuestion("");
    setAnswer("");
    switchView(next);
    if (next === "memory") memoryAddress(item.id);
  }

  const outputWarning = outputIssue && <p role="status" className="notice">{t("No audio could play. Check the output device and tap Test voice.", "No se pudo reproducir audio. Revisá la salida y tocá Probar voz.")}</p>;
  const memoryView = view === "memory" || view === "assistant";
  const activeSection = navigation.find(([id]) => id === view)!;
  const displaySearch = search.trim().toLocaleLowerCase();
  const visibleHistory = history.filter((item) =>
    (category === "all" || (item.kind ?? "event") === category) &&
    (!displaySearch || [item.notes?.title, item.notes?.summary, item.source, item.translation].some(
      (text) => text?.toLocaleLowerCase().includes(displaySearch),
    )));

  return (
    <>
      <div className="workspace">
      <aside className="sidebar">
        <button className="brand" onClick={() => switchView("home")} disabled={active || busy}>
          <img src="/icon.svg" alt="" width="34" height="34" /><span>PUENTE</span>
        </button>
        <nav aria-label={t("Main navigation", "Navegación principal")}>
          {navigation.map(([id, en, spanish, Icon]) => <button key={id}
            aria-current={view === id ? "page" : undefined} disabled={active || busy}
            onClick={() => switchView(id)}><Icon size={18} aria-hidden="true" /><span>{t(en, spanish)}</span></button>)}
        </nav>
        <div className="sidebar-footer">{t("Beyond Language.", "Más allá del idioma.")}</div>
      </aside>
      <main className="main" id="main-content">
        <header className="topbar">
          <span className="section-name">{t(activeSection[1], activeSection[2])}</span>
          <div className="actions">
            <label className="interface-language"><Languages size={16} aria-hidden="true" /><span className="sr-only">{t("Interface language", "Idioma de la interfaz")}</span>
              <select value={es ? "es" : "en"} onChange={(event) => {
                setEs(event.target.value === "es");
                localStorage.setItem("puente-interface-language", event.target.value);
              }}>
                <option value="en">English</option><option value="es">Español</option>
              </select>
            </label>
            {auth?.user.is_anonymous && <span className="guest-badge">{t("Guest", "Invitado")}</span>}
          </div>
        </header>
        <section className="content" ref={panel} tabIndex={-1} aria-label={t(activeSection[1], activeSection[2])}>
          {message && <p role="status" className="notice">{message}</p>}
          {view === "home" ? <div className="stack home-content">
            <div className="welcome"><h1>{t("The world, without barriers.", "El mundo, sin barreras.")}</h1>
            </div>
            <section className="listening-feature" aria-label={t("Listen and understand", "Escuchá y entendé")}>
              <div><p>{t("Follow events, meetings and classes in your language.", "Seguí eventos, reuniones y clases en tu idioma.")}</p>
                <button className="primary" onClick={() => switchView("live")}><Headphones size={17} />{t("Listen", "Escuchar")}<ArrowRight size={16} /></button>
              </div>
              <button type="button" className="audio-orb" onClick={() => switchView("live")} aria-label={t("Open live listening", "Abrir escucha en vivo")}><AudioLines size={42} strokeWidth={1.4} aria-hidden="true" /></button>
            </section>
            <div className="home-grid">
              <button className="action-card" onClick={() => switchView("connect")}><MessageCircle size={21} /><span><strong>{t("Connect", "Conectar")}</strong><small>{t("Start a private translated conversation", "Iniciá una conversación privada con traducción")}</small></span><ArrowRight size={16} /></button>
              <button className="action-card" onClick={() => switchView("build")}><Users size={21} /><span><strong>{t("Build together", "Construir en equipo")}</strong><small>{t("Share messages, ideas and tasks", "Compartí mensajes, ideas y tareas")}</small></span><ArrowRight size={16} /></button>
              <button className="action-card" onClick={() => switchView("memory")}><BookOpen size={21} /><span><strong>{t("Memory", "Memoria")}</strong><small>{t("Review saved sessions", "Consultá tus sesiones guardadas")}</small></span><ArrowRight size={16} /></button>
              <button className="action-card" onClick={() => switchView("assistant")}><Sparkles size={21} /><span><strong>{t("Assistant", "Asistente")}</strong><small>{t("Ask about your sessions", "Preguntá sobre tus sesiones")}</small></span><ArrowRight size={16} /></button>
            </div>
            <section className="surface stack">
              <div className="section-title"><h2>{t("Recent memories", "Recuerdos recientes")}</h2><button className="quiet" onClick={() => switchView("memory")}>{t("View all", "Ver todo")}</button></div>
              {auth?.user.is_anonymous && <p className="muted">{t("Clearing browser data can remove access to your guest history.", "Si borrás los datos del navegador, podés perder el acceso a tu historial de invitado.")}</p>}
              {history.length ? history.slice(0, 4).map((item) => <button className="history-row" key={item.id} onClick={() => openSession(item)}>
                <span>{item.notes?.title || t("Untitled session", "Sesión sin título")}</span><ArrowRight size={16} />
              </button>) : <p className="muted">{t("Your saved sessions will appear here.", "Tus sesiones guardadas van a aparecer acá.")}</p>}
            </section>
          </div> : view === "settings" ? <section className="surface stack"><h2>{t("Settings", "Ajustes")}</h2>
            <label>{t("Default translation language", "Idioma de traducción predeterminado")}
              <select value={language} disabled={Boolean(draft.translation || (mode === "mic" && draft.source))} onChange={(event) => updateLanguage(event.target.value as Language)}>
                {Object.entries(languages).map(([code, title]) => <option key={code} value={code}>{title}</option>)}
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={audioOn} onChange={(event) => updateVoice(event.target.checked)} />{t("Play translated voice", "Reproducir voz traducida")}</label>
            <label>{t("Synthesized voice", "Voz sintética")}<select value={voicePreference.startsWith("openai:") ? voicePreference : "openai:coral"} onChange={(event) => {
              setVoicePreference(event.target.value);
              localStorage.setItem("puente-voice-uri", event.target.value);
            }}>
              {["coral", "alloy", "marin", "cedar"].map((voice) => <option key={voice} value={`openai:${voice}`}>{voice}</option>)}
            </select></label>
            <label>{t("Voice volume", "Volumen de voz")} <span>{Math.round(volume * 100)}%</span>
              <input type="range" min="0" max="1" step="0.05" value={volume} onChange={(event) => {
                const next = Number(event.target.value);
                setVolume(next);
                setPlaybackVolume(next);
                if (audio.current) audio.current.volume = next;
                localStorage.setItem("puente-volume", String(next));
              }} />
            </label>
            <div className="actions"><button onClick={() => testVoice(t("This is your Puente audio test.", "Esta es tu prueba de audio de Puente."))}>{t("Test voice", "Probar voz")}</button>
              <button onClick={stopPlayback}>{t("Stop audio", "Detener audio")}</button></div>
            {voicePlaying && <p role="status">{t("Playing test voice…", "Reproduciendo voz de prueba…")}</p>}
            {outputWarning}
            <p className="muted">{t("Translated voices are AI-generated.", "Las voces traducidas se generan con IA.")}</p>
            {process.env.NODE_ENV === "development" && <a href="/diagnostics">{t("Communication diagnostics", "Diagnóstico de comunicación")}</a>}
            <p className="muted">{t("Microphone audio is sent for translation only with your permission. Sessions save text and notes.", "El audio del micrófono se envía para traducir solo con tu permiso. Las sesiones guardan texto y notas.")}</p>
            {auth?.user.email && <p>{auth.user.email}</p>}
            {auth?.user.is_anonymous && <p className="notice">{t("Your guest history is tied to this browser. Clearing browser data or switching devices can make it inaccessible.", "Tu historial de invitado está vinculado a este navegador. Si borrás sus datos o cambiás de dispositivo, podés perder el acceso.")}</p>}

          </section> :
          !db ? <section className="surface stack"><h2>{t(activeSection[1], activeSection[2])}</h2><p>{t("This workspace needs a Supabase connection.", "Este espacio necesita una conexión con Supabase.")}</p></section> :
            !auth ? <section className="surface stack auth" aria-busy={guestStatus === "loading"}>
              <h2>{t(activeSection[1], activeSection[2])}</h2>
              <p role="status">{guestStatus === "loading"
                ? t("Opening your workspace…", "Abriendo tu espacio…")
                : guestStatus === "disabled"
                  ? t("Guest access is disabled in Supabase.", "El acceso de invitado está desactivado en Supabase.")
                  : t("Could not open a guest session.", "No se pudo iniciar una sesión de invitado.")}</p>
              {guestStatus !== "loading" && <div><button onClick={() => {
                setGuestStatus("loading");
                retryGuest((value) => value + 1);
              }}>{t("Retry", "Reintentar")}</button></div>}
            </section> : view === "build" || view === "connect" ? <BuildRoom key={view} db={db} userId={auth.user.id} ai={ai} t={t} defaultLanguage={language} onSave={saveRoomConversation} privateRoom={view === "connect"} /> : view === "live" ? <div className="surface stack">
              <div className="section-title"><h2>{t("Listen & understand", "Escuchá y entendé")}</h2><span ref={meter} className={status === "listening" ? "live-indicator live-icon" : "live-indicator"} aria-hidden="true"><AudioLines size={22} /></span></div>
              <div className="actions">
                <button aria-pressed={mode === "mic"} disabled={active || busy} onClick={() => { setMode("mic"); setSegmented(localStorage.getItem("puente-segment-fallback") === "on"); resetDraft(); }}>{t("Microphone", "Micrófono")}</button>
                <button aria-pressed={mode === "text"} disabled={active || busy} onClick={() => { setMode("text"); resetDraft(); }}>{t("Text", "Texto")}</button>
              </div>
              <label>{t("Translate into", "Traducir al")}<select value={language} disabled={active || busy || Boolean(draft.translation || (mode === "mic" && draft.source))} onChange={(e) => updateLanguage(e.target.value as Language)}>
                {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </select></label>
              {mode === "mic" ? <>
                <label className="check"><input type="checkbox" checked={consent} disabled={active} onChange={(e) => setConsent(e.target.checked)} />{t("Everyone involved has agreed to have their speech sent to OpenAI for translation.", "Todas las personas involucradas aceptaron que su voz se envíe a OpenAI para traducirla.")}</label>
                <label className="check"><input type="checkbox" checked={audioOn} onChange={(event) => updateVoice(event.target.checked)} />
                  {t("Play AI-generated voice · use headphones", "Reproducir voz generada por IA · usá auriculares")}</label>
                {status === "listening" && <label>{t("Original microphone monitor · headphones only", "Monitoreo original del micrófono · solo con auriculares")}
                  <input type="range" min="0" max="1" step="0.1" value={originalVolume} onChange={(event) => {
                    const level = Number(event.target.value);
                    setOriginalLevel(level);
                    setOriginalVolume(level);
                  }} /></label>}
                {outputWarning}
                {outputIssue && audioOn && !segmented && <div><button onClick={() => { updateVoice(true); }}>{t("Enable sound", "Habilitar sonido")}</button></div>}
                <p className="muted">{t("Source", "Origen")} · {detected
                  ? (new Intl.DisplayNames([es ? "es" : "en"], { type: "language" }).of(detected) ?? detected)
                  : t("Automatic language detection", "Detección automática de idioma")}</p>
                {(active || elapsedSeconds > 0) && <div className="capture-duration">
                  <span>{t("Duration", "Duración")}</span>
                  <span role="timer" aria-label={t("Elapsed recording time", "Tiempo de grabación transcurrido")}>
                    {Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, "0")}
                  </span>
                </div>}
                {segmented && <p className="muted">{t("Captions arrive as each audio segment is translated.", "Los subtítulos aparecen a medida que se traduce cada segmento.")}</p>}
                <div className="actions">
                  {status === "idle" && <button className="primary" disabled={!consent || busy || !!(draft.source || draft.translation)} onClick={() => void start()}>{segmented ? t("Start segment captions", "Activar subtítulos por segmentos") : t("Start microphone", "Activar micrófono")}</button>}
                  {status === "idle" && !draft.source && !draft.translation && <button className="quiet" disabled={busy} onClick={() => {
                    setSegmented(!segmented);
                    localStorage.setItem("puente-segment-fallback", segmented ? "off" : "on");
                    setMessage("");
                  }}>{segmented ? t("Use Realtime", "Usar Realtime") : t("Use segment captions", "Usar subtítulos por segmentos")}</button>}
                  {status === "connecting" && <button onClick={() => { abort.current?.abort(); }}>{t("Cancel", "Cancelar")}</button>}
                  {(status === "listening" || status === "paused") && <>
                    <button onClick={() => {
                      const paused = status === "listening";
                      pausedByUser.current = paused;
                      if (paused) { stopPlayback(); audio.current?.pause(); }
                      else if (audioEnabled.current && audio.current?.srcObject) void audio.current.play().catch(() => setOutputIssue(true));
                      capture.current?.pause(paused);
                      setStatus(paused ? "paused" : "listening");
                    }}>{status === "paused" ? t("Resume", "Reanudar") : t("Pause", "Pausar")}</button>
                    <button className="primary" onClick={() => void finish()}>{t("Stop and save", "Detener y guardar")}</button>
                  </>}
                  {status === "recovering" && <button className="primary" onClick={() => void finish()}>{t("Stop and save", "Detener y guardar")}</button>}
                  <span role="status" className="muted">{status === "recovering" ? t("Reconnecting…", "Reconectando…") : status === "connecting" ? t("Connecting…", "Conectando…") : status === "finishing" ? t("Processing and saving…", "Procesando y guardando…") : status === "paused" ? t("Paused", "En pausa") : processing ? t("Translating…", "Traduciendo…") : status === "listening" ? t("● Listening", "● Escuchando") : ""}</span>
                </div>
              </> : <>
                <label>{t("Original text", "Texto original")}<textarea maxLength={6000} rows={5} disabled={busy || !!draft.translation} value={draft.source} onChange={(e) => setTranscript({ source: e.target.value, translation: "" })} /></label>
                {!draft.translation && <div><button className="primary" disabled={busy || !draft.source.trim()} onClick={() => void perform(async () => {
                  const result = await ai<{ translation: string }>("translate", { language, source: data.current.source });
                  setTranscript({ ...data.current, translation: result.translation });
                  await save();
                })}>{busy ? t("Working…", "Procesando…") : t("Translate and save", "Traducir y guardar")}</button></div>}
              </>}
              {(mode === "mic" || draft.translation) && <div className="transcripts">
                <div><h3>{t("Translation", "Traducción")}</h3><p lang={language}>{draft.translation || "…"}</p>{segmented && draft.translation && <button className="quiet" onClick={() => testVoice(draft.translation)}>{t("Listen to translation", "Escuchar traducción")}</button>}</div>
                <div><h3>{t("Original", "Original")}</h3><p>{draft.source || "…"}</p></div>
              </div>}
              {!active && (draft.translation || (mode === "mic" && draft.source)) && <div className="actions">
                <button className="primary" disabled={busy} onClick={() => void perform(save)}>{t("Save session", "Guardar sesión")}</button>
                <button disabled={busy} onClick={resetDraft}>{t("Clear", "Borrar")}</button>
              </div>}
            </div> : memoryView && <div className="memory-layout">
              <div className="memory-heading"><h2>{view === "assistant" ? t("Ask your assistant", "Preguntale al asistente") : t("My memories", "Mis recuerdos")}</h2>
                {view === "assistant" && <p>{t("Choose a session to ask questions or review opportunities and next steps.", "Elegí una sesión para hacer preguntas o revisar oportunidades y próximos pasos.")}</p>}
              </div>
              <div className="surface stack history">
                <label>{t("Search sessions", "Buscar sesiones")}<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                {history.length === 0 && <p className="muted">{t("Your saved sessions will appear here.", "Tus sesiones guardadas van a aparecer acá.")}</p>}
                {history.some((item) => item.kind && item.kind !== "event") && <label>{t("Collection", "Colección")}<select value={category} onChange={(event) => setCategory(event.target.value as SessionKind | "all")}>
                  <option value="all">{t("All", "Todo")}</option>
                  <option value="event">{t("Events", "Eventos")}</option>
                  <option value="conversation">{t("Conversations", "Conversaciones")}</option>
                  <option value="team">{t("Teams", "Equipos")}</option>
                </select></label>}
                {(displaySearch || category !== "all") && visibleHistory.length === 0 && history.length > 0 && <p className="muted">{t("No matching sessions.", "No hay sesiones que coincidan.")}</p>}
                {visibleHistory.map((item) => <button key={item.id} aria-pressed={selected?.id === item.id} disabled={busy} onClick={() => {
                  openSession(item, view === "assistant" ? "assistant" : "memory");
                }}><strong>{item.notes?.title || t("Untitled session", "Sesión sin título")}</strong><small>{new Date(item.created_at).toLocaleString(es ? "es" : "en")}</small></button>)}
              </div>
              {selected && <article className="surface stack">
                <div><h3>{selected.notes?.title || t("Untitled session", "Sesión sin título")}</h3>
                  <time className="muted" dateTime={selected.created_at}>{new Date(selected.created_at).toLocaleString(es ? "es" : "en")}</time>
                </div>
                {selected.notes ? <div className="stack" lang={selected.language}>
                  <p>{selected.notes.summary}</p>
                  {Object.entries(memoryFields).map(([field, label]) => {
                    const items = selected.notes?.[field as keyof typeof memoryFields];
                    return Array.isArray(items) && items.length > 0 ? <section key={field}>
                      <h4>{t(label[0], label[1])}</h4><ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </section> : null;
                  })}
                </div> : <div><button disabled={busy} onClick={() => void perform(() => summarize(selected))}>{busy ? t("Working…", "Procesando…") : t("Generate summary", "Generar resumen")}</button></div>}
                <details><summary>{t("Transcripts", "Transcripciones")}</summary><div className="transcripts">
                  <div><h4>{t("Translation", "Traducción")}</h4><p lang={selected.language}>{selected.translation || "…"}</p></div>
                  <div><h4>{t("Original", "Original")}</h4><p>{selected.source || "…"}</p></div>
                </div></details>
                <form className="stack" onSubmit={(event) => {
                  event.preventDefault();
                  setAnswer("");
                  void perform(async () => setAnswer((await ai<{ answer: string }>("ask", { id: selected.id, question })).answer));
                }}>
                  <label>{t("Ask about this session", "Preguntá sobre esta sesión")}<input required maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} /></label>
                  <div><button className="primary" disabled={busy || !question.trim()}>{t("Ask", "Preguntar")}</button></div>
                </form>
                {answer && <p className="notice whitespace-pre-wrap" role="status" lang={selected.language}>{answer}</p>}
                <div><button className="danger" disabled={busy} onClick={() => {
                  if (!window.confirm(t("Delete this session permanently?", "¿Eliminar esta sesión de forma permanente?"))) return;
                  void perform(async () => {
                    const { error } = await db.from("puente_sessions").delete().eq("id", selected.id);
                    if (error) throw error;
                    setHistory((items) => items.filter((item) => item.id !== selected.id));
                    setSelected(null);
                    memoryAddress();
                    setAnswer("");
                    setQuestion("");
                  });
                }}>{t("Delete session", "Eliminar sesión")}</button></div>
              </article>}
            </div>}
        </section>
      </main>
      </div>
      <audio ref={audio} muted={!audioOn} autoPlay playsInline />
    </>
  );
}
