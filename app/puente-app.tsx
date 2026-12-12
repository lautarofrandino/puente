"use client";

import { useEffect, useRef, useState } from "react";
import { createClient, type Session as AuthSession } from "@supabase/supabase-js";
import { isLanguage, languages, releaseLanguages, memoryFields, type Language, type Notes, type Session, type SessionKind } from "../lib/languages";
import { listen } from "../lib/realtime";
import { recordSegments } from "../lib/segment-capture";
import { setOriginalVolume } from "../lib/audio-capture";
import { audioSegment, communicationRequest, CommunicationError } from "../lib/communication-client";
import type { ConversationCheckpoint } from "../lib/conversation-checkpoint";
import { persistMemory } from "../lib/memory-adapter";
import { describeBrowserVoice, describeVoiceError, type VoiceCode } from "../lib/voice-errors";
import { enqueueVoice, outputContext, setPlaybackOutput, setPlaybackVolume, stopPlayback, unlockPlayback } from "../lib/playback";
import { interfaceLocaleCookie } from "../lib/interface-locale";
import { ensureGuestSession } from "../lib/guest-auth";
import SettingsExperience, { type SettingsSection } from "./settings-experience";
import { accountPreferences, defaultPreferences, normalizePreferences, preferenceKey, readPreferences, supportedVoices, type Preferences } from "../lib/preferences";
import packageInfo from "../package.json";
import ConnectionAccount from "./connection-account";
import { viewFromPath, viewPaths, type View } from "../lib/views";
import VoiceQuestion from "./voice-question";
import LocalConversation from "./local-conversation";
import ExploreHome from "./explore-home";
import { draftKey, emptyEvent, highlights, importText, readDraft, type EventInfo, type ExploreDraft, type ExploreMeta } from "../lib/explore";
import ConnectedWorld from "./connected-world";
import { BuildRoom } from "./build-room";
import { ArrowLeft, ArrowRight, Mic, AudioLines, BookOpen, Headphones, House, MessageCircle, Settings, Sparkles, Users } from "lucide-react";

const navigation = [
  ["home", "Home", "Inicio", House],
  ["connect", "Connect", "Conectar", MessageCircle],
  ["build", "Spaces", "Espacios", Users],
  ["live", "Explore", "Explorar", Headphones],
  ["memory", "Memory", "Memoria", BookOpen],
  ["assistant", "Assistant", "Asistente", Sparkles],
  ["settings", "Settings", "Ajustes", Settings],
] as const;


const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const db = url && key ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } }) : null;
const columns = "id, created_at, language, source, translation, notes";
const categorizedColumns = `${columns}, kind, moments`;
const conversationColumns = `${categorizedColumns}, conversation_meta`;
const blank = { source: "", translation: "" };
type Segment = typeof blank & { start_ms: number };

export default function PuenteApp({ initialView, initialLocale }: { initialView: View; initialLocale: "en" | "es" }) {
  const [preferences, setPreferences] = useState({ ...defaultPreferences, locale: initialLocale });
  const preferenceRevision = useRef(0);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("account");
  const es = preferences.locale === "es";
  const t = (en: string, spanish: string) => es ? spanish : en;
  const [online, setOnline] = useState(true);
  const [connectMode, setConnectMode] = useState<"local" | "remote" | "messages" | null>(null);
  const [view, setView] = useState<View>(initialView);
  const identity = useRef<string | undefined>(undefined);
  const [auth, setAuth] = useState<AuthSession | null>(null);
  const [guestStatus, setGuestStatus] = useState<"loading" | "ready" | "error" | "disabled">("loading");
  const [guestRetry, retryGuest] = useState(0);
  const [sessionLanguage, setSessionLanguage] = useState<Language | null>(null);
  const [sessionSource, setSourceOverride] = useState<Language | "auto" | null>(null);
  const [sessionDevice, setInputDevice] = useState<string | null>(null);
  const [sessionAutoplay, setSessionAutoplay] = useState<boolean | null>(null);
  const [sessionCaptions, setSessionCaptions] = useState<boolean | null>(null);
  const [sessionVoice, setSessionVoice] = useState<Preferences["voice"] | null>(null);
  const [sessionRate, setSessionRate] = useState<number | null>(null);
  const language = view === "live" ? sessionLanguage ?? preferences.language : preferences.language;
  const sourceOverride = sessionSource ?? preferences.source;
  const inputDevice = sessionDevice ?? preferences.microphoneId;
  const voicePreference = view === "live" ? sessionVoice ?? preferences.voice : preferences.voice;
  const speechRate = sessionRate ?? preferences.rate;
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [marked, setMarked] = useState<number[]>([]);
  const moments = useRef<number[]>([]);
  const [citations, setCitations] = useState<{ position: number; startMs: number }[]>([]);
  const [mode, setMode] = useState<"mic" | "text">("mic");
  const [exploreOpen, setExploreOpen] = useState(false);
  const [event, setEvent] = useState(emptyEvent);
  const [personal, setPersonal] = useState("");
  const [progress, setProgress] = useState(false);
  const [recovery, setRecovery] = useState<ExploreDraft | null>(null);
  const [checkpoint, setCheckpoint] = useState<"idle"|"saved"|"failed">("idle");
  const [headphones, setHeadphones] = useState(false);
  const captionsEnd = useRef<HTMLParagraphElement>(null);
  const latestExplore = useRef({personal, event, elapsed:0});
  const [consent, setConsent] = useState(false);
  const audioOn = view === "live" ? sessionAutoplay ?? preferences.autoplay : preferences.autoplay;
  const [originalVolume, setOriginalLevel] = useState(0);
  const audioEnabled = useRef(false);
  const [processing, setProcessing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const elapsedCaptureMs = useRef(0);
  const [detected, setDetected] = useState("");
  const [outputIssue, setOutputIssue] = useState<false | true | VoiceCode>(false);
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
  const [editingNotes, setEditingNotes] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [liveQuestion, setLiveQuestion] = useState("");
  const [liveAnswer, setLiveAnswer] = useState("");
  const [liveQuestionBusy, setLiveQuestionBusy] = useState(false);
  const liveQuestionJob = useRef<AbortController | null>(null);
  const [homeQuestion, setHomeQuestion] = useState("");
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
  const owner = auth?.user.id;
  const canRecover = Boolean(draft.source || draft.translation);
  useEffect(() => {
    latestExplore.current = {personal,event,elapsed:elapsedSeconds};
  }, [personal,event,elapsedSeconds]);
  useEffect(() => {
    const output = captionsEnd.current;
    if (active && output) output.scrollTop = output.scrollHeight;
  }, [active,draft.translation]);
  useEffect(() => {
    setRecovery(null);
    if (!owner) return;
    try { setRecovery(readDraft(localStorage.getItem(draftKey(owner)), isLanguage)); }
    catch { setCheckpoint("failed"); }
  }, [owner]);
  useEffect(() => {
    if (!owner || !progress || !exploreOpen || mode !== "mic" || !canRecover) return;
    function write() {
      if (!owner || identity.current !== owner || !draftId.current || !(data.current.source || data.current.translation)) return;
      const snapshot: ExploreDraft = { id:draftId.current, language: sessionLanguage ?? preferences.language, ...latestExplore.current, ...data.current,
        moments:moments.current, segments:[...segments.current.values()] };
      try {
        localStorage.setItem(draftKey(owner), JSON.stringify(snapshot));
        setCheckpoint("saved");
      } catch { setCheckpoint("failed"); }
    }
    write();
    const interval = window.setInterval(write, 5000);
    window.addEventListener("pagehide", write);
    return () => { clearInterval(interval); window.removeEventListener("pagehide",write); };
  }, [owner, progress, exploreOpen, mode, canRecover, sessionLanguage, preferences.language, status]);


  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    const navigateBack = () => {
      if (abort.current && !abort.current.signal.aborted) {
        abort.current.abort();
        capture.current = null;
        acceptingSpeech.current = false;
        if (timer.current) clearTimeout(timer.current);
        audio.current?.pause();
        stopPlayback();
        setStatus("idle");
      }
      const params = new URLSearchParams(location.search);
      if (params.has("connect")) { setConnectMode(params.get("mode") === "messages" ? "messages" : "remote"); setView("connect"); }
      else if (params.has("room")) setView("build");
      else setView(viewFromPath(location.pathname) ?? "home");
    };
    window.addEventListener("popstate", navigateBack);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("popstate", navigateBack);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    const browserPreferences = readPreferences(localStorage, navigator.languages?.length ? navigator.languages : [navigator.language]);
    const persistedLocale = document.cookie.split(";").some((entry) => entry.trim().startsWith(`${interfaceLocaleCookie}=`));
    setPreferences(persistedLocale ? { ...browserPreferences, locale: initialLocale } : browserPreferences);
    setPreferencesReady(true);
    setSegmented(localStorage.getItem("puente-segment-fallback") === "on");
    const invite = new URLSearchParams(location.search);
    if (invite.has("connect")) { setConnectMode(invite.get("mode") === "messages" ? "messages" : "remote"); setView("connect"); }
    else if (invite.has("room")) setView("build");
    else if (invite.has("session")) setView("memory");
    if (!db) return;
    const { data: { subscription } } = db.auth.onAuthStateChange((_, session) => {
      const previous = identity.current;
      identity.current = session?.user.id;
      setAuth(session);
      if (!session || (previous && previous !== session.user.id)) {
        abort.current?.abort();
        capture.current = null;
        setConsent(false);
        setExploreOpen(false);
        setPersonal("");
        setEvent(emptyEvent);
        setProgress(false);
        setHeadphones(false);
        setCheckpoint("idle");
        setMarked([]);
        moments.current = [];
        if (draftTick.current) clearTimeout(draftTick.current);
        draftTick.current = null;
        stopPlayback();
        if (timer.current) clearTimeout(timer.current);
        setStatus("idle");
        setHistory([]);
        setProfileName("");
        setPreferences(readPreferences(localStorage, navigator.languages));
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
        identity.current = session.user.id;
        setAuth(session);
        setGuestStatus("ready");
      }
    }).catch((error: { code?: string }) => {
      if (mounted) setGuestStatus(error?.code === "anonymous_provider_disabled" ? "disabled" : "error");
    });
    return () => { mounted = false; };
  }, [guestRetry]);

  const userId = auth?.user.id;
  const verified = Boolean(auth && !auth.user.is_anonymous);
  useEffect(() => {
    if (!db || !userId || !verified) return;
    let current = true;
    const revision = preferenceRevision.current;
    const guest = readPreferences(localStorage, navigator.languages);
    let cached = guest;
    try {
      cached = normalizePreferences(JSON.parse(localStorage.getItem(`${preferenceKey}:${userId}`) ?? "null"), guest);
    } catch { /* Ignore corrupt local data. */ }
    setPreferences(cached);
    void Promise.all([
      db.from("connection_profiles").select("display_name,language,voice").eq("user_id", userId).maybeSingle(),
      db.from("puente_preferences").select("preferences").eq("user_id", userId).maybeSingle(),
    ]).then(([profile, saved]) => {
      if (!current) return;
      setProfileName(profile.data?.display_name ?? "");
      if (preferenceRevision.current !== revision) return;
      const fromAccount = saved.data?.preferences ?? { language: profile.data?.language, voice: profile.data?.voice };
      setPreferences((local) => normalizePreferences({ ...fromAccount, microphoneId: local.microphoneId, outputId: local.outputId }, local));
    });
    return () => { current = false; };
  }, [userId, verified]);

  useEffect(() => {
    audioEnabled.current = audioOn;
    setPlaybackVolume(preferences.translatedVolume);
    if (audio.current) audio.current.volume = preferences.translatedVolume;
  }, [audioOn, preferences.translatedVolume]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.motion = preferences.reducedMotion ? "reduced" : "system";
    root.dataset.textScale = preferences.textScale;
  }, [preferences.reducedMotion, preferences.textScale]);

  async function applyOutput(device: string) {
    const player = audio.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    await setPlaybackOutput(device);
    if (player?.setSinkId) await player.setSinkId(device);
  }

  useEffect(() => {
    void applyOutput(preferences.outputId).catch(() => {});
  }, [preferences.outputId]);

  function changePreferences(patch: Partial<Preferences>) {
    preferenceRevision.current++;
    const next = normalizePreferences({ ...preferences, ...patch }, preferences);
    localStorage.setItem(verified && userId ? `${preferenceKey}:${userId}` : preferenceKey, JSON.stringify(next));
    setPreferences(next);
  }

  useEffect(() => {
    if (!preferencesReady) return;
    const locale = es ? "es" : "en";
    document.documentElement.lang = locale;
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${interfaceLocaleCookie}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }, [es, preferencesReady]);

  useEffect(() => {
    if (!db || !auth || !["home", "memory", "assistant", "live"].includes(view)) return;
    let cancelled = false;
    const historyQuery = (fields: string) => db.from("puente_sessions").select(fields)
      .order("created_at", { ascending: false }).limit(100);
    void (async () => {
      const first = await historyQuery(conversationColumns);
      const categorized = first.error?.code === "42703" ? await historyQuery(categorizedColumns) : first;
      const { data, error } = categorized.error?.code === "42703" ? await historyQuery(columns) : categorized;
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
    void readSavedSession(id).then((data) => {
      if (current && new URLSearchParams(location.search).get("session") === id) {
        setSelected((selected) => selected?.id === id ? selected : data);
      }
    }).catch(() => {
      if (current) setMessage(es ? "Esta sesión no está disponible." : "This session is unavailable.");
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
    const first = await query(conversationColumns);
    const categorized = first.error?.code === "42703" ? await query(categorizedColumns) : first;
    const { data, error } = categorized.error?.code === "42703" ? await query(columns) : categorized;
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
      text, language, voice: voicePreference, rate: speechRate,
      token: async () => (await db?.auth.getSession())?.data.session?.access_token,
      onPlaying: (playing) => {
        setVoicePlaying(playing);
        if (forCapture && acceptingSpeech.current && !headphones) capture.current?.pause(playing || pausedByUser.current);
      },
      onFallback: (code) => setMessage(describeBrowserVoice(code, t)),
      onError: setOutputIssue,
    });
  }

  function testVoice(text: string) {
    stopPlayback();
    setOutputIssue(false);
    void unlockPlayback().catch(() => {});
    queueSpeech(text, Boolean(capture.current));
  }

  async function refreshMicrophones() {
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        setInputDevices((await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput" && device.deviceId));
      }
    } catch { setInputDevices([]); }
  }

  function discardRecovery() {
    if (owner) {
      try { localStorage.removeItem(draftKey(owner)); }
      catch { setMessage(t("Could not remove the local draft.", "No se pudo eliminar el borrador local.")); return; }
    }
    setRecovery(null);
    setCheckpoint("idle");
  }

  function closeExplore() {
    if (progress && draftId.current) discardRecovery();
    resetDraft();
    setProgress(false);
    setPersonal("");
    setEvent(emptyEvent);
    setHeadphones(false);
    setConsent(false);
    setElapsedSeconds(0);
    setDetected("");
    setExploreOpen(false);
    setSessionLanguage(null);
    setSourceOverride(null);
    setInputDevice(null);
    setSessionAutoplay(null);
    setSessionCaptions(null);
    setSessionVoice(null);
    setSessionRate(null);
    stopPlayback();
  }

  function beginExplore(next: "mic"|"text", info:EventInfo) {
    if (recovery && next === "mic") {
      setMessage(t("Review or discard the existing draft first.", "Primero revisá o descartá el borrador pendiente."));
      return;
    }
    setMessage("");
    resetDraft();
    setEvent(info);
    setMode(next);
    setExploreOpen(true);
    setOutputIssue(false);
    setSegmented(localStorage.getItem("puente-segment-fallback") === "on");
  }

  function reviewDraft() {
    if (!recovery) return;
    setMode("mic");
    setMessage("");
    setExploreOpen(true);
    setProgress(true);
    setPersonal(recovery.personal);
    setEvent(recovery.event);
    setSessionLanguage(recovery.language);
    setElapsedSeconds(recovery.elapsed);
    draftId.current = recovery.id;
    segments.current = new Map(recovery.segments.map(s => [s.start_ms,s]));
    moments.current = recovery.moments;
    setMarked(recovery.moments);
    setTranscript({source:recovery.source,translation:recovery.translation});
  }

  function resetDraft() {
    liveQuestionJob.current?.abort();
    setLiveQuestionBusy(false);
    setLiveQuestion("");
    setLiveAnswer("");
    moments.current = [];
    setMarked([]);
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
    if (!db || !owner || identity.current !== owner) throw new Error(t("Check your session.", "Revisá tu sesión."));
    const transcript = data.current;
    if (!transcript.source.trim() && !transcript.translation.trim()) {
      throw new Error(t("No speech was captured.", "No se capturó voz."));
    }
    const id = draftId.current ?? (draftId.current = crypto.randomUUID());
    const recorded = Array.from(segments.current.values()).sort((a, b) => a.start_ms - b.start_ms);
    const { error } = await persistMemory(db, { id, language, ...transcript,
      segments: recorded.length ? recorded : [{ start_ms: 0, ...transcript }], moments: moments.current,
    });
    if (error) throw new Error(t("Could not save. You can retry.", "No se pudo guardar. Podés reintentar."));
    if (identity.current !== owner) return;
    const info = latestExplore.current;
    const explore: ExploreMeta = {event: { ...info.event, name: info.event.name.trim() }, personal: info.personal.trim(),
      origin: mode, highlights: highlights(moments.current, recorded) };
    const metadata = await db.from("puente_sessions").update({notes:{explore}})
      .eq("id",id).eq("owner_id",owner).eq("kind","event").is("notes",null);
    if (metadata.error) throw new Error(t("Transcript saved. Retry saving your notes.", "Transcripción guardada. Volvé a guardar las notas."));
    const session = await readSavedSession(id);
    if (identity.current !== owner) return;
    if (!session.notes?.explore) throw new Error(t("Check the saved session before retrying.", "Revisá la sesión guardada antes de volver a intentar."));
    closeExplore();
    showSavedSession(session);
    try { await summarize(session); }
    catch { setMessage(t("Session saved. Retry the summary in Memory.", "Sesión guardada. Podés volver a generar el resumen en Memoria.")); }
  }

  async function checkpointConversation(snapshot: ConversationCheckpoint) {
    if (!db) throw new Error("Supabase unavailable");
    const { error } = await db.rpc("puente_checkpoint_conversation", {
      p_id: snapshot.id, p_language: snapshot.language, p_duration_ms: snapshot.durationMs, p_segments: snapshot.segments,
    });
    if (error) throw error;
  }

  async function saveLocalConversation(snapshot: ConversationCheckpoint) {
    if (!db || !snapshot.segments.length) return;
    const { id, language, segments: recorded } = snapshot;
    let categorized;
    try { await checkpointConversation(snapshot); }
    catch (error) {
      if ((error as { code?: string }).code !== "PGRST202") throw error;
      const source = recorded.map((segment) => segment.source).join("\n");
      const translation = recorded.map((segment) => segment.translation).join("\n");
      const saved = await persistMemory(db, { id, language, source, translation, segments: recorded });
      if (saved.error) throw saved.error;
      categorized = await db.from("puente_sessions").update({ kind: "conversation" }).eq("id", id);
    }
    const session = await readSavedSession(id);
    showSavedSession(session);
    await perform(() => summarize(session));
    if (categorized?.error && categorized.error.code !== "42703") {
      setMessage(t("Saved, but could not categorize this session.", "Se guardó la sesión, pero no se pudo categorizar."));
    }
  }

  function showSavedSession(session: Session) {
    setHistory((items) => [session, ...items.filter((item) => item.id !== session.id)]);
    openSession(session);
  }

  async function savePrivateConversation(roomId: string, target: Language, messages: { id: string; translation: string }[], snapshotId?: string) {
    if (!db) return;
    const id = snapshotId ?? crypto.randomUUID();
    const payload = { p_room: roomId, p_id: id, p_language: target, p_messages: messages };
    const checkpoint = await db.rpc(snapshotId ? "puente_checkpoint_private_conversation" : "puente_save_private_conversation", payload);
    const { error } = snapshotId && checkpoint.error?.code === "PGRST202"
      ? await db.rpc("puente_save_private_conversation", { ...payload, p_messages: messages.slice(0, 50) }) : checkpoint;
    if (error) throw new Error(t("Could not save the authorized messages.", "No se pudieron guardar los mensajes autorizados."));
    const session = await readSavedSession(id);
    showSavedSession(session);
    await perform(() => summarize(session));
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
      if (progress && preferences.saveAfterStop && (data.current.source || data.current.translation)) await save();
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
    setSessionLanguage(language);
    draftId.current = crypto.randomUUID();
    setDetected("");
    setOriginalLevel(0);
    elapsedCaptureMs.current = 0;
    setElapsedSeconds(0);
    setProcessing(false);
    setStatus("connecting");
    liveStarted.current = Date.now();
    const controller = new AbortController();
    abort.current = controller;
    const synthesizedPreference = voicePreference !== "openai:coral" || speechRate !== 1;
    let fallback = segmented || synthesizedPreference || sourceOverride !== "auto" || !window.RTCPeerConnection;
    const beginSegments = (offset = 0) => recordSegments(
        async (blob, start_ms) => {
          setProcessing(true);
          try {
            const { source, translation, sourceLanguage } = await audioSegment(blob, language, token, controller.signal, "translate", sourceOverride === "auto" ? undefined : sourceOverride);
            if (controller.signal.aborted || !source.trim()) return;
            if (sourceLanguage) setDetected(sourceLanguage);
            if (audioEnabled.current && !pausedByUser.current && acceptingSpeech.current && translation) queueSpeech(translation, true);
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
        controller.signal, { context: outputContext(), level: setMicLevel, skipSilence: true, monitor: true, deviceId: inputDevice || undefined },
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
            setOriginalLevel(preferences.originalVolume);
            setOriginalVolume(preferences.originalVolume);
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
        { context: outputContext(), level: setMicLevel, monitor: true, deviceId: inputDevice || undefined, outputBlocked: () => {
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
      if (controller.signal.aborted) { capture.current = null; setStatus("idle"); return; }
      if (fallback) setSegmented(true);
      setOriginalLevel(preferences.originalVolume);
      setOriginalVolume(preferences.originalVolume);
      setConsent(false);
      void refreshMicrophones();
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
    setSessionAutoplay(enabled);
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

  function updateLanguage(next: Language) { setSessionLanguage(next); }

  function switchView(next: View) {
    if (next === "connect" && view === "home") setConnectMode(null);
    setMessage("");
    const current = new URL(location.href);
    current.pathname = viewPaths[next];
    if (next !== "memory") current.searchParams.delete("session");
    if (next !== "live") liveQuestionJob.current?.abort();
    if (next !== "connect" && next !== "settings") {
      current.searchParams.delete("connect");
      current.searchParams.delete("mode");
    }
    if (next !== "build" && next !== "settings") current.searchParams.delete("room");
    if (current.href !== location.href) window.history.pushState(window.history.state, "", current);
    if (next !== "live" && view === "live" && !exploreOpen) {
      setSessionLanguage(null);
      setSourceOverride(null);
      setInputDevice(null);
      setSessionAutoplay(null);
      setSessionCaptions(null);
      setSessionVoice(null);
      setSessionRate(null);
    }
    setView(next);
    stopPlayback();
    window.scrollTo(0, 0);
  }

  function downloadJson(filename: string, data: unknown) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const address = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = address;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(address), 1000);
  }

  function openSession(item: Session, next: "memory" | "assistant" = "memory") {
    setSelected(item);
    setEditingNotes(false);
    setQuestion("");
    setAnswer("");
    setCitations([]);
    switchView(next);
    if (next === "memory") memoryAddress(item.id);
  }

  const outputWarning = outputIssue && <p role="status" className="notice">{describeVoiceError(outputIssue === true ? "voice_autoplay" : outputIssue, t)}</p>;
  const memoryView = view === "memory" || view === "assistant";
  const activeSection = navigation.find(([id]) => id === view)!;
  const displaySearch = search.trim().toLocaleLowerCase();
  const visibleHistory = history.filter((item) =>
    (category === "all" || (item.kind ?? "event") === category) &&
    (!displaySearch || [item.notes?.title, item.notes?.summary, item.notes?.explore?.event.name, item.notes?.explore?.personal, item.source, item.translation].some(
      (text) => text?.toLocaleLowerCase().includes(displaySearch),
    )));

  return (
    <>
      <div className="workspace">
      <header className="product-header polished-header">
        <div className="brand-account">
          <button className="brand" onClick={() => switchView("home")} disabled={active || busy}>
            <img src="/icon.svg" alt="" width="31" height="31" /><span>PUENTE</span>
          </button>
          <button className="profile-button" onClick={() => { setSettingsSection("account"); switchView("settings"); }} disabled={active || busy}>
            {verified ? <><span className="profile-avatar" aria-hidden="true">{(profileName || auth?.user.email || "P").trim().slice(0, 2).toUpperCase()}</span>
              <span>{profileName || auth?.user.email?.split("@")[0] || t("Profile", "Perfil")}</span></>
              : t("Sign in", "Iniciar sesión")}
          </button>
        </div>
        <button className="quiet icon-button" onClick={() => switchView("settings")} disabled={active || busy}
          aria-label={t("Settings", "Ajustes")}><Settings size={19} /></button>
      </header>
      <main className="main" id="main-content">
        <section className="content" ref={panel} tabIndex={-1} aria-label={t(activeSection[1], activeSection[2])}>
          {!online && <p role="status" className="notice">{t("Offline. Reconnect to use communication services.", "Sin conexión. Reconectate para usar los servicios de comunicación.")}</p>}
          {message && <p role="status" className="notice">{message}</p>}
          {view === "home" ? <div className="stack home-content">
            <section className="orbital-home">
              <ConnectedWorld reducedMotion={preferences.reducedMotion} />
              <h1>{t("The world speaks your language.", "El mundo habla tu idioma.")}</h1>
              <p>{t("Meet people. Discover knowledge. Build without borders.", "Conocé personas. Descubrí conocimiento. Construí sin fronteras.")}</p>
            </section>
            <div className="module-grid">
              {([
                ["connect", MessageCircle, "Connect", "Conectar", "Talk across languages", "Conversá en distintos idiomas"],
                ["live", Headphones, "Explore", "Explorar", "Follow events and classes", "Seguí eventos y clases"],
                ["build", Users, "Build", "Construir", "Collaborate in private spaces", "Colaborá en espacios privados"],
                ["memory", BookOpen, "Memory", "Memoria", "Revisit what mattered", "Volvé a lo que importó"],
              ] as const).map(([id, Icon, en, spanish, description, descripcion]) => <button key={id} className="module-card" onClick={() => switchView(id)}>
                <Icon size={21} aria-hidden="true" /><span><strong>{t(en, spanish)}</strong><small>{t(description, descripcion)}</small></span><ArrowRight size={16} aria-hidden="true" />
              </button>)}
            </div>
            <form className="home-assistant" onSubmit={(event) => {
              event.preventDefault();
              const session = history[0];
              if (!session || !homeQuestion.trim()) return;
              openSession(session, "assistant");
              setQuestion(homeQuestion.trim());
            }}>
              <Sparkles size={18} aria-hidden="true" />
              <label className="sr-only" htmlFor="home-question">{t("Question for your latest memory", "Pregunta sobre tu último recuerdo")}</label>
              <input id="home-question" value={homeQuestion} onChange={(event) => setHomeQuestion(event.target.value)} maxLength={1000}
                placeholder={t("Ask about your latest memory", "Preguntá sobre tu último recuerdo")} disabled={!history.length} />
              {history.length > 0 && <VoiceQuestion token={token} language={language} onText={setHomeQuestion} t={t} />}
              {history.length > 0 ? <button disabled={!homeQuestion.trim()}>{t("Continue", "Continuar")}</button>
                : <button type="button" onClick={() => switchView("assistant")}>{t("Assistant", "Asistente")}</button>}
            </form>
            <section className="surface stack">
              <div className="section-title"><h2>{t("Recent memories", "Recuerdos recientes")}</h2><button className="quiet" onClick={() => switchView("memory")}>{t("View all", "Ver todo")}</button></div>
              {auth?.user.is_anonymous && <p className="muted">{t("Clearing browser data can remove access to your guest history.", "Si borrás los datos del navegador, podés perder el acceso a tu historial de invitado.")}</p>}
              {history.length ? history.slice(0, 4).map((item) => <button className="history-row" key={item.id} onClick={() => openSession(item)}>
                <span>{item.notes?.title || t("Untitled session", "Sesión sin título")}</span><ArrowRight size={16} />
              </button>) : <p className="muted">{t("Your saved sessions will appear here.", "Tus sesiones guardadas van a aparecer acá.")}</p>}
            </section>
          </div> : view === "settings" ? <SettingsExperience
            value={preferences} change={changePreferences} t={t} section={settingsSection} select={setSettingsSection} token={token}
            onOutputChange={applyOutput} version={packageInfo.version} diagnostics={process.env.NODE_ENV === "development"}
            account={<div className="stack"><h2>{t("Account", "Cuenta")}</h2>
              {verified && <div className="actions"><span className="profile-avatar" aria-hidden="true">{(profileName || auth?.user.email || "P").slice(0, 2).toUpperCase()}</span>
                <strong>{profileName || auth?.user.email?.split("@")[0]}</strong></div>}
              {auth?.user.is_anonymous && <p className="notice">{t("Guest mode. Your history is tied to this browser until you link an account.", "Modo invitado. El historial queda vinculado a este navegador hasta que vincules una cuenta.")}</p>}
              {db && auth ? <ConnectionAccount key={auth.user.id} db={db} user={auth.user} language={preferences.language} voice={preferences.voice} t={t}
                onNameChange={setProfileName}
                onSignOut={async () => {
                  const { error } = await db.auth.signOut();
                  if (error) throw error;
                  setGuestStatus("loading");
                  retryGuest((value) => value + 1);
                }}
                applyPreferences={(nextLanguage, nextVoice) => changePreferences({ language: nextLanguage, voice: nextVoice as Preferences["voice"] })} />
              : <p className="muted">{t("Account service is unavailable.", "El servicio de cuenta no está disponible.")}</p>}
            </div>}
            saveAccount={db && auth && verified ? async () => {
              const { error } = await db.from("puente_preferences").upsert({ user_id: auth.user.id, preferences: accountPreferences(preferences) });
              if (error) throw error;
            } : undefined}
            exportData={db && auth ? async () => {
              const records: unknown[] = [];
              for (let start = 0; ; start += 100) {
                const { data, error } = await db.from("puente_sessions").select("*").eq("owner_id", auth.user.id)
                  .order("created_at", { ascending: false }).order("id").range(start, start + 99);
                if (error) throw error;
                records.push(...data);
                if (data.length < 100) break;
              }
              downloadJson("puente-memory.json", records);
            } : undefined}
            deleteData={db && auth ? async () => {
              const { error } = await db.from("puente_sessions").delete().eq("owner_id", auth.user.id);
              if (error) throw error;
              setHistory([]);
              setSelected(null);
            } : undefined}
          /> :
          view === "connect" ? <div className="stack connect-workspace">
              <div className="connect-back">
                <button className="quiet" onClick={() => connectMode ? setConnectMode(null) : switchView("home")}><ArrowLeft size={17} />{connectMode === "local" ? t("Connect", "Conectar") : connectMode ? t("Modes", "Modalidades") : t("Home", "Inicio")}</button>
              </div>
              {!connectMode ? <div className="connect-entry stack">
                <div className="connect-intro"><span className="connect-emblem" aria-hidden="true"><MessageCircle size={29} /></span>
                  <h1>{t("Connect", "Conectar")}</h1>
                  <p>{t("Talk naturally. Each person receives the conversation in their own language.", "Conversá con naturalidad. Cada persona recibe la conversación en su idioma.")}</p>
                </div>
                <div className="connect-modes" aria-label={t("Connection modes", "Modalidades de conversación")}>
                {([
                  ["local", Mic, "In person", "En persona", "Interpret turns on one device", "Interpretá turnos en un dispositivo"],
                  ["remote", Users, "Remote", "A distancia", "Invite someone to exchange voice turns", "Invitá a alguien a intercambiar turnos de voz"],
                  ["messages", MessageCircle, "Messages", "Mensajes", "Exchange private texts and voice notes", "Intercambiá textos privados y notas de voz"],
                ] as const).map(([id, Icon, en, spanish, desc, description]) => <button className="connect-mode" key={id} onClick={() => setConnectMode(id)}>
                  <Icon size={21} aria-hidden="true" /><span><strong>{t(en, spanish)}</strong><small>{t(desc, description)}</small></span><ArrowRight size={16} aria-hidden="true" />
                </button>)}
              </div></div> : !db || !auth ? <section className="surface stack" aria-busy={guestStatus === "loading"}>
                <p role="status">{db && guestStatus === "loading" ? t("Opening your workspace…", "Abriendo tu espacio…")
                  : t("Could not open a Puente session.", "No se pudo abrir una sesión de Puente.")}</p>
                {db && guestStatus !== "loading" && <div><button onClick={() => {
                  setGuestStatus("loading");
                  retryGuest((value) => value + 1);
                }}>{t("Retry", "Reintentar")}</button></div>}
              </section> : connectMode === "local" ? <LocalConversation key={auth.user.id} ownerId={auth.user.id} preferences={preferences} token={token} t={t} onCheckpoint={checkpointConversation} onSave={saveLocalConversation} onExit={() => setConnectMode(null)} />
                : <BuildRoom key={`${auth.user.id}:${connectMode}`} db={db} userId={auth.user.id} ai={ai} t={t} defaultLanguage={language} preferences={preferences}
                    onSave={saveRoomConversation} privateRoom profileName={profileName} updatePreferences={changePreferences} guest={auth.user.is_anonymous} connectionMode={connectMode} onPrivateSave={savePrivateConversation} />}
            </div> :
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
            </section> : view === "build" && auth.user.is_anonymous ? <section className="surface stack">
              <h2>{t("Use a verified account", "Usá una cuenta verificada")}</h2>
              <p>{t("Link an email to open private conversations and spaces while keeping your guest memories.", "Vinculá un correo para abrir conversaciones y espacios sin perder los recuerdos de invitado.")}</p>
              <div><button className="primary" onClick={() => switchView("settings")}>{t("Open account settings", "Abrir ajustes de cuenta")}</button></div>
            </section> : view === "build" ? <BuildRoom key={`${view}:${auth.user.id}`} db={db} userId={auth.user.id} ai={ai} t={t} defaultLanguage={language} preferences={preferences} onSave={saveRoomConversation} /> : view === "live" ? !exploreOpen ?
              <ExploreHome sessions={history} t={t} open={item => openSession(item)} begin={beginExplore}
                recover={recovery ? reviewDraft : undefined} discard={() => {
                  if (window.confirm(t("Delete the draft from this device?", "¿Eliminar el borrador de este dispositivo?"))) { discardRecovery(); setMessage(""); }
                }} />
              : <div className="explore-session stack" data-active={active}>
              <div className="explore-heading">
                <button className="quiet" disabled={busy || active} onClick={() => {
                  if ((canRecover || personal.trim()) && !window.confirm(t("Discard this session and local draft?", "¿Descartar esta sesión y su borrador local?"))) return;
                  closeExplore(); setMessage("");
                }}><ArrowLeft size={17}/>{t("Explore","Explorar")}</button>
                <h2>{mode === "mic" ? t("Live listening","Escucha en vivo") : t("Import text","Importar texto")}</h2>
                {mode === "mic" && <span ref={meter} className={status === "listening" ? "live-indicator live-icon" : "live-indicator"} aria-hidden="true"><AudioLines size={22}/></span>}
              </div>
              <details className="explore-event"><summary>{event.name || t("Assign to an event or course","Asignar a un evento o curso")}</summary>
                <div className="explore-pair">
                  <label>{t("Name","Nombre")}<input disabled={busy} maxLength={100} value={event.name} onChange={e => setEvent({...event,name:e.target.value})}/></label>
                  <label>{t("Date","Fecha")}<input type="date" disabled={busy} value={event.date} onChange={e => setEvent({...event,date:e.target.value})}/></label>
                </div>
              </details>
              <label>{t("Translate into", "Traducir al")}<select value={language} disabled={active || busy || Boolean(draft.translation || (mode === "mic" && draft.source))} onChange={(e) => updateLanguage(e.target.value as Language)}>
                {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{new Intl.DisplayNames([preferences.locale],{type:"language"}).of(code) ?? name}</option>)}
              </select></label>
              {mode === "mic" ? <>
                <details><summary>{t("Session voice settings", "Voz de esta sesión")}</summary><div className="stack">
                  <label>{t("Voice", "Voz")}<select disabled={active || busy} value={voicePreference} onChange={(event) => setSessionVoice(event.target.value as Preferences["voice"])}>
                    {supportedVoices.map((voice) => <option key={voice} value={`openai:${voice}`}>{voice}</option>)}
                  </select></label>
                  <label>{t("Speed", "Velocidad")} · {speechRate.toFixed(1)}×<input disabled={active || busy} type="range" min=".7" max="1.4" step=".1" value={speechRate} onChange={(event) => setSessionRate(+event.target.value)} /></label>
                  {(voicePreference !== "openai:coral" || speechRate !== 1) && <p className="muted">{t("This voice or speed uses segmented interpretation.", "Esta voz o velocidad usa el intérprete por segmentos.")}</p>}
                </div></details>
                <label>{t("Source language", "Idioma de origen")}<select disabled={active || busy} value={sourceOverride} onChange={(event) => setSourceOverride(event.target.value as Language | "auto")}>
                  <option value="auto">{t("Detect automatically", "Detectar automáticamente")}</option>
                  {Object.entries(releaseLanguages).map(([code, title]) => <option key={code} value={code}>{new Intl.DisplayNames([preferences.locale],{type:"language"}).of(code) ?? title}</option>)}
                </select></label>
                {sourceOverride !== "auto" && <p className="muted">{t("Manual source selection uses the segmented interpreter.", "La selección manual de origen usa el intérprete por segmentos.")}</p>}
                {inputDevices.length > 0 && <label>{t("Microphone", "Micrófono")}<select disabled={active || busy} value={inputDevice} onChange={(event) => setInputDevice(event.target.value)}>
                  <option value="">{t("System default", "Predeterminado del sistema")}</option>
                  {inputDevices.filter((device) => device.deviceId !== "default").map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t("Microphone", "Micrófono")} ${index + 1}`}</option>)}
                </select></label>}
                {!active && !canRecover && <div className="stack explore-consent">
                <label className="check"><input type="checkbox" checked={consent} disabled={active} onChange={(e) => setConsent(e.target.checked)} />{t("Everyone involved has agreed to have their speech sent to OpenAI for translation.", "Todas las personas involucradas aceptaron que su voz se envíe a OpenAI para traducirla.")}</label>
                <label className="check"><input type="checkbox" checked={headphones} onChange={e => setHeadphones(e.target.checked)} />
                  {t("I’m wearing headphones. Keep listening during segment playback.","Uso auriculares. Mantener la captura al reproducir los segmentos.")}</label>
                <label className="check"><input type="checkbox" checked={progress} onChange={e => setProgress(e.target.checked)} />
                  {preferences.saveAfterStop ? t("Allow a text draft on this device and save to Memory on finish.", "Autorizo un borrador de texto en este dispositivo y guardarlo en Memoria al finalizar.") : t("Allow a text draft on this device. I’ll decide whether to save it to Memory.", "Autorizo un borrador de texto en este dispositivo. Después decidiré si guardarlo en Memoria.")}</label>
                <small>{t("Drafts remain in this browser until saved or discarded. No audio is saved.", "El borrador queda en este navegador hasta guardarlo o descartarlo. No se guarda audio.")}</small>
                </div>}
                {progress && checkpoint !== "idle" && <small role="status">{checkpoint === "saved" ? t("Draft saved on this device", "Borrador guardado en este dispositivo") : t("Could not save this draft locally.", "No se pudo guardar el borrador local.")}</small>}
                <label className="check explore-audio"><input type="checkbox" checked={audioOn} onChange={(event) => updateVoice(event.target.checked)} />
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
                {marked.length > 0 && <p role="status">{marked.length} {t("marked moments", "momentos marcados")}</p>}
                <small>{segmented || sourceOverride !== "auto" || voicePreference !== "openai:coral" || speechRate !== 1
                  ? t("Segments of up to 10 s · session limit 2 min 30 s", "Segmentos de hasta 10 s · límite de sesión 2 min 30 s")
                  : t("Realtime · up to 30 min. Segment fallback available.", "Realtime · hasta 30 min. Respaldo por segmentos disponible.")}</small>
                <div className="actions explore-controls">
                  {status === "idle" && !canRecover && <button className="primary" disabled={!consent || busy || !!(draft.source || draft.translation)} onClick={() => void start()}>{segmented ? t("Start segment captions", "Activar subtítulos por segmentos") : t("Start microphone", "Activar micrófono")}</button>}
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
                    <button disabled={marked.length >= 50} onClick={() => {
                      const mark = elapsedSeconds * 1000;
                      if (moments.current.at(-1) === mark) return;
                      moments.current = [...moments.current, mark];
                      setMarked(moments.current);
                    }}>{t("Highlight", "Destacar")}</button>
                    <button className="primary" onClick={() => void finish()}>{progress && preferences.saveAfterStop ? t("Finish and save", "Finalizar y guardar") : t("Finish", "Finalizar")}</button>
                  </>}
                  {status === "recovering" && <button className="primary" onClick={() => void finish()}>{progress && preferences.saveAfterStop ? t("Finish and save", "Finalizar y guardar") : t("Finish", "Finalizar")}</button>}
                  <span role="status" className="muted">{status === "recovering" ? t("Reconnecting…", "Reconectando…") : status === "connecting" ? t("Connecting…", "Conectando…") : status === "finishing" ? t("Processing and saving…", "Procesando y guardando…") : status === "paused" ? t("Paused", "En pausa") : processing ? t("Translating…", "Traduciendo…") : status === "listening" ? t("● Listening", "● Escuchando") : ""}</span>
                </div>
              </> : <>
                <label>{t("UTF-8 text or Markdown · up to 6,000 characters","Texto UTF-8 o Markdown · hasta 6000 caracteres")}
                  <input type="file" accept=".txt,.md,.markdown" disabled={busy || !!draft.translation} onChange={e => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = "";
                    if (!file) return;
                    void perform(async () => {
                      try {
                        if (file.size > 24000) throw Error();
                        const source = importText(file.name, await file.arrayBuffer());
                        if (identity.current === owner) setTranscript({source,translation:""});
                      } catch { throw new Error(t("Choose a non-empty UTF-8 .txt or .md file up to 6,000 characters.","Elegí un archivo .txt o .md en UTF-8 con entre 1 y 6000 caracteres.")); }
                    });
                  }}/>
                </label>
                <small>{t("Review before sending authorized text to OpenAI and saving it in Memory.", "Revisá el texto antes de enviarlo a OpenAI y guardarlo en Memoria. Usá solo contenido autorizado.")}</small>
                <label>{t("Original text", "Texto original")}<textarea maxLength={6000} rows={5} disabled={busy || !!draft.translation} value={draft.source} onChange={(e) => setTranscript({ source: e.target.value, translation: "" })} /></label>
                {!draft.translation && <div><button className="primary" disabled={busy || !draft.source.trim()} onClick={() => void perform(async () => {
                  const result = await ai<{ translation: string }>("translate", { language, source: data.current.source });
                  if (!result.translation?.trim() || identity.current !== owner) throw new Error(t("Translation unavailable.","Traducción no disponible."));
                  setTranscript({ ...data.current, translation: result.translation });
                  await save();
                })}>{busy ? t("Working…", "Procesando…") : t("Translate and save", "Traducir y guardar")}</button></div>}
              </>}
              {mode === "mic" && <label className="check"><input type="checkbox" checked={sessionCaptions ?? preferences.captions} onChange={(event) => setSessionCaptions(event.target.checked)} />{t("Show captions in this session", "Mostrar subtítulos en esta sesión")}</label>}
              {((mode === "mic" && (sessionCaptions ?? preferences.captions)) || (mode === "text" && draft.translation)) && <div className="transcripts explore-captions">
                <div><h3>{t("Translation", "Traducción")}</h3><p ref={captionsEnd} lang={language} aria-live="off">{draft.translation || "…"}</p>{!active && segmented && draft.translation && <button className="quiet" onClick={() => testVoice(draft.translation)}>{t("Listen to translation", "Escuchar traducción")}</button>}</div>
                <div><h3>{t("Original", "Original")}</h3><p>{draft.source || "…"}</p></div>
              </div>}
              <label className="explore-personal">{t("My notes","Mis notas")}<textarea disabled={busy} rows={3} maxLength={4000} value={personal} placeholder={t("Write down an idea or question…","Anotá una idea o pregunta…")} onChange={e => setPersonal(e.target.value)}/></label>
              {mode === "mic" && (draft.source || draft.translation) && <form className="surface stack" onSubmit={(event) => {
                event.preventDefault();
                if (!liveQuestion.trim()) return;
                liveQuestionJob.current?.abort();
                const controller = new AbortController();
                liveQuestionJob.current = controller;
                setLiveQuestionBusy(true);
                setLiveAnswer("");
                const source = (data.current.source || data.current.translation).slice(-8000);
                void ai<{ answer: string }>("ask_live", { language, question: liveQuestion, source }, controller.signal).then(({ answer }) => {
                  if (!controller.signal.aborted) setLiveAnswer(answer);
                }).catch(() => {
                  if (!controller.signal.aborted) setLiveAnswer(t("Could not answer this question.", "No se pudo responder la pregunta."));
                }).finally(() => { if (liveQuestionJob.current === controller) setLiveQuestionBusy(false); });
              }}>
                <h3>{t("Ask about these captions", "Preguntá sobre estos subtítulos")}</h3>
                <label>{t("Question", "Pregunta")}<input required maxLength={1000} value={liveQuestion} onChange={(event) => setLiveQuestion(event.target.value)} /></label>
                <div><button disabled={liveQuestionBusy || !liveQuestion.trim()}>{liveQuestionBusy ? t("Working…", "Procesando…") : t("Ask", "Preguntar")}</button></div>
                {liveAnswer && <p role="status" className="whitespace-pre-wrap">{liveAnswer}</p>}
              </form>}
              {!active && (draft.translation || (mode === "mic" && draft.source)) && <div className="actions">
                <button className="primary" disabled={busy} onClick={() => void perform(save)}>{t("Save session", "Guardar sesión")}</button>
                <button disabled={busy} onClick={() => { if (window.confirm(t("Discard this session?", "¿Descartar la sesión?"))) closeExplore(); }}>{t("Discard", "Descartar")}</button>
              </div>}
            </div> : memoryView && <div className="memory-layout">
              <div className="memory-heading"><h2>{view === "assistant" ? t("Ask your assistant", "Preguntale al asistente") : t("Personal memory", "Memoria personal")}</h2>
                {view === "memory" && <p>{t("Your private records. Shared summaries stay in their spaces.", "Tus registros privados. Los resúmenes compartidos quedan en sus espacios.")}</p>}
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
                  {selected.conversation_meta && <div className="muted">
                    {typeof selected.conversation_meta.durationMs === "number" && <small>{t("Duration", "Duración")} · {Math.floor(selected.conversation_meta.durationMs / 60000)}:{String(Math.floor(selected.conversation_meta.durationMs / 1000) % 60).padStart(2, "0")}</small>}
                    {!!selected.conversation_meta.participants?.length && <div><small>{t("Participants", "Participantes")} · {selected.conversation_meta.participants.map((side) => side === 0 ? t("You", "Vos") : t("Other person", "Otra persona")).join(", ")}</small></div>}
                    {!!selected.conversation_meta.targetLanguages?.length && <div><small>{t("Languages", "Idiomas")} · {
                      [...new Set([...(selected.conversation_meta.sourceLanguages ?? []), ...selected.conversation_meta.targetLanguages])].filter(isLanguage)
                        .map((language) => new Intl.DisplayNames([preferences.locale], { type: "language" }).of(language) ?? languages[language]).join(", ")
                    }</small></div>}
                  </div>}
                  <div className="actions">
                    <button className="quiet" onClick={() => downloadJson(`puente-${selected.id}.json`, selected)}>{t("Export session", "Exportar sesión")}</button>
                    {selected.notes?.summary && !editingNotes && <button className="quiet" onClick={() => {
                      setEditTitle(selected.notes?.title ?? "");
                      setEditSummary(selected.notes?.summary ?? "");
                      setEditingNotes(true);
                    }}>{t("Edit title and summary", "Editar título y resumen")}</button>}
                  </div>
                  {selected.notes?.explore && <section className="explore-context stack">
                    <small>{selected.notes.explore.origin === "text" ? t("Imported text","Texto importado") : t("Listening session","Sesión de escucha")}</small>
                    {selected.notes.explore.event.name && <strong>{selected.notes.explore.event.name}{selected.notes.explore.event.date && " · " + selected.notes.explore.event.date}</strong>}
                    {selected.notes.explore.personal && <div><h4>{t("My notes","Mis notas")}</h4><p className="whitespace-pre-wrap">{selected.notes.explore.personal}</p></div>}
                    {!!selected.notes.explore.highlights.length && <details><summary>{t("Highlights","Momentos destacados")}</summary>
                      {selected.notes.explore.highlights.map(({ms,excerpt}) => <p key={ms}><strong>{Math.floor(ms/60000)}:{String(Math.floor(ms/1000)%60).padStart(2,"0")}</strong> {excerpt}</p>)}</details>}
                  </section>}
                  {!selected.notes?.explore && !!selected.moments?.length && <p className="muted">{t("Marked moments", "Momentos marcados")} · {selected.moments.map((ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`).join(" · ")}</p>}
                </div>
                {editingNotes && selected.notes && <form className="stack" onSubmit={(event) => {
                  event.preventDefault();
                  const notes = { ...selected.notes!, title: editTitle.trim(), summary: editSummary.trim() };
                  if (!notes.title || !notes.summary) return;
                  void perform(async () => {
                    const { error } = await db.from("puente_sessions").update({ notes }).eq("id", selected.id).eq("owner_id", auth.user.id);
                    if (error) throw error;
                    setSelected({ ...selected, notes });
                    setHistory((current) => current.map((item) => item.id === selected.id ? { ...item, notes } : item));
                    setEditingNotes(false);
                  });
                }}>
                  <label>{t("Title", "Título")}<input required maxLength={160} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} /></label>
                  <label>{t("Summary", "Resumen")}<textarea required rows={5} maxLength={6000} value={editSummary} onChange={(event) => setEditSummary(event.target.value)} /></label>
                  <div className="actions"><button className="primary" disabled={busy}>{t("Save changes", "Guardar cambios")}</button>
                    <button type="button" disabled={busy} onClick={() => setEditingNotes(false)}>{t("Cancel", "Cancelar")}</button></div>
                </form>}
                {selected.notes?.summary ? <div className="stack" lang={selected.language}>
                  <h4>{t("AI summary","Resumen de IA")}</h4>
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
                  setCitations([]);
                  void perform(async () => {
                    const result = await ai<{ answer: string; citations?: { position: number; startMs: number }[] }>("ask", { id: selected.id, question });
                    setAnswer(result.answer);
                    setCitations(result.citations ?? []);
                  });
                }}>
                  <label>{t("Ask about this session", "Preguntá sobre esta sesión")}<input required maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} /></label>
                  <div className="actions"><VoiceQuestion token={token} language={selected.language} onText={setQuestion} t={t} />
                    <button className="primary" disabled={busy || !question.trim()}>{t("Ask", "Preguntar")}</button></div>
                </form>
                {citations.length > 0 && <p className="muted">{t("Evidence", "Evidencia")} · {citations.map((entry) => `${t("segment", "segmento")} ${entry.position + 1} (${Math.floor(entry.startMs / 1000)}s)`).join(" · ")}</p>}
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
