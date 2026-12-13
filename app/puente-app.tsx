"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient, type Session as AuthSession } from "@supabase/supabase-js";
import { isLanguage, languages, memoryFields, type Language, type Notes, type Session, type SessionKind } from "../lib/languages";
import { listen } from "../lib/realtime";
import { recordSegments } from "../lib/segment-capture";
import { listeningCycle } from "../lib/listening-cycle";
import { renewalMs } from "../lib/explore";
import { selectEvidence, type Citation } from "../lib/evidence";
import { clockLabel, localLanguage, listeningTimings, matchingTrack, shouldSpeak } from "../lib/interpretation";
import { openMicrophone } from "../lib/audio-capture";
import { audioSegment, communicationRequest, CommunicationError } from "../lib/communication-client";
import { clearRecoveryCopies, type ConversationCheckpoint } from "../lib/conversation-checkpoint";
import { type Collection, relatedMemories, memoryTime, memoryDuration, findMemories, memoryLabel, memoryTitle } from "../lib/memory-library";
import { persistMemory } from "../lib/memory-adapter";
import { describeBrowserVoice, describeVoiceError, type VoiceCode } from "../lib/voice-errors";
import { enqueueVoice, outputContext, setPlaybackOutput, setPlaybackVolume, stopPlayback, unlockPlayback } from "../lib/playback";
import { interfaceLocaleCookie } from "../lib/interface-locale";
import { ensureGuestSession } from "../lib/guest-auth";
import SettingsExperience, { type SettingsSection } from "./settings-experience";
import { accountPreferences, defaultPreferences, normalizePreferences, preferenceKey, readPreferences, type Preferences } from "../lib/preferences";
import packageInfo from "../package.json";
import ConnectionAccount from "./connection-account";
import AreaNav from "./area-nav";
import { appRoute, areaAddress, type View } from "../lib/views";
import VoiceQuestion from "./voice-question";
import LocalConversation from "./local-conversation";
import ExploreHome from "./explore-home";
import { detachRecording, listeningStore } from "../lib/listening-store";
import { finalKey, queuedFinals, includesCheckpoint, cloudDraft, expandListening, listeningLimit, draftKey, emptyEvent, highlights, importText, readDraft, type EventInfo, type ExploreDraft, type ExploreMeta } from "../lib/explore";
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
const conversationColumns = `${categorizedColumns}, conversation_meta, room_context`;
const blank = { source: "", translation: "" };
type Segment = typeof blank & { start_ms: number; sourceLanguage?: string };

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
  const [navigationLocked,setNavigationLocked]=useState(false);
  const [locationRevision,setLocationRevision]=useState(0);
  const questionRevision=useRef(0);
  const authRevision=useRef(0);
  const identity = useRef<string | undefined>(undefined);
  const [auth, setAuth] = useState<AuthSession | null>(null);
  const [guestStatus, setGuestStatus] = useState<"loading" | "ready" | "error" | "disabled">("loading");
  const [guestRetry, retryGuest] = useState(0);
  const [sessionLanguage, setSessionLanguage] = useState<Language | null>(null);
  const [sessionSource, setSourceOverride] = useState<Language | "auto" | null>(null);
  const [sessionDevice, setInputDevice] = useState<string | null>(null);
  const [sessionAutoplay, setSessionAutoplay] = useState<boolean | null>(null);
  const [sessionCaptions, setSessionCaptions] = useState<boolean | null>(null);
  const language = view === "live" ? sessionLanguage ?? preferences.language : preferences.language;
  const sourceOverride = sessionSource ?? preferences.source;
  const inputDevice = sessionDevice ?? preferences.microphoneId;
  const voicePreference = preferences.voice;
  const speechRate = preferences.rate;
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [marked, setMarked] = useState<number[]>([]);
  const moments = useRef<number[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [partialAnswer,setPartialAnswer]=useState(false);
  const [mode, setMode] = useState<"mic" | "text">("mic");
  const [exploreOpen, setExploreOpen] = useState(false);
  const [event, setEvent] = useState(emptyEvent);
  const [personal, setPersonal] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const recordingStart=useRef<string|undefined>(undefined);
  const jobs=useRef(new Map<string,AbortController>());
  const [jobStatus,setJobStatus]=useState<Record<string,"saving"|"saved"|"analysis"|"done"|"failed">>({});
  const [progress, setProgress] = useState(false);
  const [recovery, setRecovery] = useState<ExploreDraft | null>(null);
  const [checkpoint, setCheckpoint] = useState<"idle"|"saved"|"failed">("idle");
  const store = useRef<ReturnType<typeof listeningStore> | null>(null);
  const [sync, setSync] = useState<"idle"|"waiting"|"saved"|"failed">("idle");
  const [durationLimit,setDurationLimit] = useState(listeningLimit);
  const [headphones, setHeadphones] = useState(false);
  const captionsEnd = useRef<HTMLParagraphElement>(null);
  const latestExplore = useRef({personal, event, elapsed:0});
  const [consent, setConsent] = useState(false);
  const audioOn = view === "live" ? sessionAutoplay ?? true : preferences.autoplay;
  const timings = useRef(listeningTimings());
  const [rtcPlaying,setRtcPlaying] = useState(false);
  const [scope,setScope] = useState<"session"|"event"|"library"|"selection"|"project"|"personal">("session");
  const audioEnabled = useRef(false);
  const [processing, setProcessing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const elapsedCaptureMs = useRef(0);
  const [detected, setDetected] = useState("");
  const spoken = detected || (sourceOverride === "auto" ? "" : sourceOverride);
  const [matching,setMatching]=useState(false);
  const sameLanguage = mode==="mic" && (spoken === language || matching);
  const displayLanguage = (code:string) => code && isLanguage(code)
    ? new Intl.DisplayNames([preferences.locale],{type:"language"}).of(code) : t("Automatic","Automático");
  const captionsRequired=!audioOn || sameLanguage || preferences.translatedVolume===0;
  const showCaptions=captionsRequired || (sessionCaptions ?? preferences.captions);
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
  const [moreHistory,setMoreHistory]=useState(false);
  const [historyState,setHistoryState]=useState<"loading"|"ready"|"error">("loading");
  const [deleting,setDeleting]=useState(false);
  const [refreshHistory,setRefreshHistory]=useState(0);
  const [compare,setCompare]=useState<string[]>([]);
  const [selected, setSelected] = useState<Session | null>(null);
  useEffect(()=>{
    setScope("session");
    setCompare([]);
    setCitations([]);
    setAnswer("");
    setPartialAnswer(false);
  },[selected?.id]);
  const [editingNotes, setEditingNotes] = useState(false);
  const [editClass,setEditClass]=useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [liveQuestion, setLiveQuestion] = useState("");
  const [liveAnswer, setLiveAnswer] = useState("");
  const [liveQuestionBusy, setLiveQuestionBusy] = useState(false);
  const liveQuestionJob = useRef<AbortController | null>(null);
  const [homeQuestion, setHomeQuestion] = useState("");
  const [question, setQuestion] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Collection>("all");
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
    store.current = null;
    setSync("idle");
    setRecovery(null);
    if (!owner) return;
    try {
      const pending=readDraft(localStorage.getItem(draftKey(owner)),isLanguage);
      if(pending && !localStorage.getItem(finalKey(owner,pending.id))){
        if(auth?.user.is_anonymous && pending.startedAt && Date.parse(pending.startedAt)+86400000<Date.now())localStorage.removeItem(draftKey(owner));
        else setRecovery(pending);
      }
    }
    catch { setCheckpoint("failed"); }
  }, [owner]);
  useEffect(() => {
    if (deleting || reviewing || !owner || !progress || !exploreOpen || mode !== "mic" || !canRecover) return;
    let nextSync = 0;
    let syncing = false;
    let savedContent = "";
    function write() {
      if (!owner || identity.current !== owner || !draftId.current || !(data.current.source || data.current.translation)) return;
      const snapshot: ExploreDraft = { startedAt:recordingStart.current,id:draftId.current, language: sessionLanguage ?? preferences.language, ...latestExplore.current, ...data.current,
        moments:moments.current, segments:[...segments.current.values()].sort((a,b)=>a.start_ms-b.start_ms), revision:store.current?.revision() };
      const content = JSON.stringify([snapshot.id,snapshot.source.length,snapshot.translation.length,snapshot.personal,snapshot.event,snapshot.moments]);
      if (db && !syncing && content !== savedContent && Date.now() >= nextSync) {
        const writer = store.current ??= listeningStore(db,owner);
        syncing = true;
        nextSync = Date.now()+30000;
        setSync("waiting");
        void writer.write(snapshot).then(() => {
          savedContent = content;
          if (store.current === writer) setSync("saved");
        }, () => {
          if (store.current === writer) setSync("failed");
        }).finally(()=>{ syncing=false; });
      }
      try {
        localStorage.setItem(draftKey(owner), JSON.stringify(snapshot));
        setCheckpoint("saved");
      } catch { setCheckpoint("failed"); }
    }
    write();
    const resumeSync = () => { nextSync=0; write(); };
    window.addEventListener("online",resumeSync);
    const interval = window.setInterval(write, 5000);
    window.addEventListener("pagehide", write);
    return () => { clearInterval(interval); window.removeEventListener("online",resumeSync); window.removeEventListener("pagehide",write); };
  }, [deleting, reviewing, owner, progress, exploreOpen, mode, canRecover, sessionLanguage, preferences.language, status]);


  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    const navigateBack = () => {
      if (abort.current && !abort.current.signal.aborted) {
        abort.current.abort();
        capture.current = null;
        acceptingSpeech.current = false;
        if (timer.current) clearTimeout(timer.current);
        audio.current?.pause();
        setStatus("idle");
      }
      const route=appRoute(new URL(location.href));
      stopPlayback();
      liveQuestionJob.current?.abort();
      questionRevision.current++;
      setConsent(false);
      if(!draftId.current) setProgress(false);
      setRtcPlaying(false);
      setAnswer("");
      setQuestion("");
      setCompare([]);
      setScope("session");
      setEditingNotes(false);
      setCitations([]);
      setSelected(null);
      setMessage("");
      setConnectMode(route.mode);
      setView(route.view);
      setLocationRevision(n=>n+1);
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
    setSegmented(false);
    const route=appRoute(new URL(location.href));
    setConnectMode(route.mode);
    setView(route.view);
    if (!db) return;
    const { data: { subscription } } = db.auth.onAuthStateChange((event, session) => {
      if(event!=="INITIAL_SESSION" || session) authRevision.current++;
      if(session) setGuestStatus("ready");
      const previous = identity.current;
      identity.current = session?.user.id;
      setAuth(session);
      if (!session || (previous && previous !== session.user.id)) {
        questionRevision.current++;
        for(const task of jobs.current.values()) task.abort();
        jobs.current.clear(); setJobStatus({});
        abort.current?.abort();
        acceptingSpeech.current=false;
        audio.current?.pause();
        if(audio.current) audio.current.srcObject=null;
        liveQuestionJob.current?.abort();
        liveQuestionJob.current=null;
        setLiveQuestion("");
        setLiveAnswer("");
        setLiveQuestionBusy(false);
        setRecovery(null);
        setReviewing(false);
        setProcessing(false);
        setBusy(false);
        setSessionLanguage(null);
        setMatching(false);
        setVoicePlaying(false);
        setOutputIssue(false);
        setSourceOverride(null);
        setSessionAutoplay(null);
        setSessionCaptions(null);
        setInputDevice(null);
        setRtcPlaying(false);
        setDetected("");
        setElapsedSeconds(0);
        setMessage("");
        setScope("session");
        setPartialAnswer(false);
        setHistoryState("loading");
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
        setSearch("");
        setCategory("all");
        setHomeQuestion("");
        setEditingNotes(false);
        setEditTitle("");
        setEditClass("");
        setEditSummary("");
        setCompare([]);
        setCitations([]);
        setMoreHistory(false);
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
      liveQuestionJob.current?.abort();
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
    const revision=authRevision.current;
    void ensureGuestSession(db).then((session) => {
      if (mounted && revision===authRevision.current) {
        identity.current = session.user.id;
        setAuth(session);
        setGuestStatus("ready");
      }
    }).catch((error: { code?: string }) => {
      if (mounted && revision===authRevision.current) setGuestStatus(error?.code === "anonymous_provider_disabled" ? "disabled" : "error");
    });
    return () => { mounted = false; };
  }, [guestRetry]);

  const userId = auth?.user.id;
  const verified = Boolean(auth && !auth.user.is_anonymous);
  useEffect(() => {
    if (!db || !userId) return;
    if(!verified){
      let active=true;
      void db.from("connection_profiles").select("display_name").eq("user_id",userId).maybeSingle().then(({data})=>{
        if(active && data)setProfileName(data.display_name);
      });
      return ()=>{active=false};
    }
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
    audioEnabled.current = audioOn && (!sameLanguage || segmented);
    if (view==="live" && sameLanguage && exploreOpen) stopPlayback();
    setPlaybackVolume(preferences.translatedVolume);
    if (audio.current) audio.current.volume = preferences.translatedVolume;
  }, [audioOn, sameLanguage, segmented, view, exploreOpen, preferences.translatedVolume]);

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

  async function readHistoryPage(offset:number) {
    if (!db || !owner || identity.current!==owner) throw Error(t("Check your session.","Revisá tu sesión."));
    const query = (fields:string)=>db!.from("puente_sessions").select(fields)
      .eq("owner_id",owner).order("created_at",{ascending:false}).order("id").range(offset,offset+100);
    const first=await query(conversationColumns);
    const categorized=first.error?.code==="42703" ? await query(categorizedColumns) : first;
    const {data,error}=categorized.error?.code==="42703" ? await query(columns) : categorized;
    if(error || identity.current!==owner) throw Error(t("Could not load history.","No se pudo cargar el historial."));
    return {items:(data as unknown as Session[]).slice(0,100).map(expandListening),more:data.length>100};
  }

  useEffect(() => {
    if (!db || !owner || !["home","memory","assistant","live"].includes(view)) return;
    let cancelled=false;
    setHistoryState("loading");
    void readHistoryPage(0).then(({items,more})=>{
        if(cancelled || identity.current!==owner) return;
        setHistoryState("ready");
        setHistory(items);
        setMoreHistory(more);
        if (view === "live" && !draftId.current) setRecovery(local => {
          const same = local && items.find(item=>item.id===local.id);
          if (same && !same.notes?.explore?.listening?.pending) return null;
          const remote = same ? cloudDraft(same) : items.map(cloudDraft).find(item=>item&&!jobs.current.has(item.id));
          if(remote && jobs.current.has(remote.id))return null;
          if (!local) return remote ?? null;
          if (!remote || remote.id !== local.id) return local;
          if (local.source.startsWith(remote.source) && local.translation.startsWith(remote.translation))
            return {...local,revision:remote.revision};
          return remote;
        });
    }).catch(()=>{if(!cancelled) setHistoryState("error");});
    return () => { cancelled = true; };
  }, [owner, view, refreshHistory]);

  useEffect(()=>{
    if(historyState!=="error") return;
    const retry=()=>setRefreshHistory(n=>n+1);
    window.addEventListener("online",retry);
    return ()=>window.removeEventListener("online",retry);
  },[historyState]);

  useEffect(() => {
    if (!db || !auth || view !== "memory") return;
    const id=appRoute(new URL(location.href)).session;
    if (!id) return;
    let current = true;
    void readSavedSession(id).then((data) => {
      if (current && new URLSearchParams(location.search).get("session") === id) {
        setSelected((selected) => selected?.id === id ? selected : data);
      }
    }).catch(() => {
      if (current && new URLSearchParams(location.search).get("session")===id) {
        setSelected(null);
        setMessage(es ? "Esta sesión no está disponible." : "This session is unavailable.");
      }
    });
    return () => { current = false; };
  }, [owner, view, locationRevision]);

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
    if (!db || !owner || identity.current!==owner) throw new Error(t("Session unavailable.","Sesión no disponible."));
    const query = (fields: string) => db.from("puente_sessions").select(fields).eq("owner_id",owner).eq("id", id).single();
    const first = await query(conversationColumns);
    const categorized = first.error?.code === "42703" ? await query(categorizedColumns) : first;
    const { data, error } = categorized.error?.code === "42703" ? await query(columns) : categorized;
    if (error || identity.current!==owner) throw Error(t("Session unavailable.","Sesión no disponible."));
    return expandListening(data as unknown as Session);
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
    timings.current.level(level);
    meter.current?.style.setProperty("--mic-level", String(level));
  }

  function queueSpeech(text: string, forCapture = false) {
    const meter=timings.current;
    enqueueVoice({
      text, language, voice: voicePreference, rate: speechRate,
      onQueue:ms=>{if(forCapture)meter.stage("queue",ms)},
      token: async () => (await db?.auth.getSession())?.data.session?.access_token,
      onPlaying: (playing) => {
        setVoicePlaying(playing);
        if (playing && forCapture) meter.response("audio");
        if (forCapture && acceptingSpeech.current && !headphones) capture.current?.pause(playing || pausedByUser.current);
      },
      onFallback: (code) => setMessage(describeBrowserVoice(code, t)),
      onError: setOutputIssue,
    });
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
      try {
        const key = draftKey(owner);
        const local = readDraft(localStorage.getItem(key),isLanguage);
        if (!local || local.id === (draftId.current ?? recovery?.id)) localStorage.removeItem(key);
      }
      catch { setMessage(t("Could not remove the local draft.", "No se pudo eliminar el borrador local.")); return; }
    }
    setRecovery(null);
    setCheckpoint("idle");
  }

  async function deleteMemories(id?:string) {
    if(!db || !owner || identity.current!==owner) throw Error(t("Check your session.","Revisá tu sesión."));
    if([...jobs.current.keys()].some(key=>!id || key===id)) throw Error(t("Wait for saving to finish.","Esperá a que termine el guardado."));
    setDeleting(true);
    try {
      if(!id || draftId.current===id) await store.current?.drain();
      if(identity.current!==owner) return;
      const query=db.from("puente_sessions").delete().eq("owner_id",owner);
      const result=id ? await query.eq("id",id).select("id").single() : await query;
      if(result.error) throw Error(t("Could not delete cloud memories.","No se pudieron eliminar los recuerdos de la nube."));
      if(identity.current!==owner) return;
      if(!id || draftId.current===id){
        resetDraft();
        setExploreOpen(false);
        setProgress(false);
        setPersonal("");
        setEvent(emptyEvent);
        setConsent(false);
      }
      if(!id || recovery?.id===id) setRecovery(null);
      setHistory(items=>id?items.filter(item=>item.id!==id):[]);
      if(!id) setMoreHistory(false);
      setSelected(null);
      setAnswer("");
      setQuestion("");
      setHomeQuestion("");
      setCitations([]);
      setCompare([]);
      setEditingNotes(false);
      setEditTitle("");
      setEditSummary("");
      if(id) window.history.replaceState(window.history.state,"",areaAddress(new URL(location.href),view));
      try {
        for(const key of queuedFinals(localStorage,owner,id)) localStorage.removeItem(key);
        setJobStatus(current=>Object.fromEntries(Object.entries(current).filter(([key])=>id && key!==id)));
        clearRecoveryCopies(localStorage,owner,draftKey(owner),id);
      }
      catch {
        const warning=t("Cloud deletion succeeded. Clear local site data before reconnecting to prevent pending copies from syncing.","Se borró la copia en la nube. Borrá los datos locales del sitio antes de reconectar para evitar que se sincronicen copias pendientes.");
        setMessage(warning);
        throw Error(warning);
      }
    } finally {setDeleting(false);}
  }

  function closeExplore() {
    if (progress && draftId.current) discardRecovery();
    resetDraft();
    setProgress(false);
    setPersonal("");
    setEvent(emptyEvent);
    setHeadphones(false);
    setDurationLimit(listeningLimit);
    setConsent(false);
    setElapsedSeconds(0);
    setMatching(false);
    setDetected("");
    setExploreOpen(false);
    setSessionLanguage(null);
    setSourceOverride(null);
    setInputDevice(null);
    setSessionAutoplay(null);
    setSessionCaptions(null);
    stopPlayback();
  }

  function restoreListeningPreferences() {
    try {
      const saved=JSON.parse(localStorage.getItem("puente-listen:"+owner) ?? "{}");
      if (isLanguage(saved.language)) setSessionLanguage(saved.language);
      if (isLanguage(saved.source) || saved.source==="auto") setSourceOverride(saved.source);
      if (typeof saved.audio==="boolean") setSessionAutoplay(saved.audio);
      if (typeof saved.captions==="boolean") setSessionCaptions(saved.captions);
    } catch { /* Storage may be unavailable. */ }
  }

  function beginExplore(next: "mic"|"text", info:EventInfo) {
    if (recovery && !recovery.revision && next === "mic") {
      setMessage(t("Review or discard the existing draft first.", "Primero revisá o descartá el borrador pendiente."));
      return;
    }
    setMessage("");
    resetDraft();
    setEvent(info);
    setMode(next);
    restoreListeningPreferences();
    setExploreOpen(true);
    setOutputIssue(false);
    setSegmented(false);
  }

  function reviewDraft(recovery: ExploreDraft | null) {
    if (!recovery) return;
    setMode("mic");
    setMessage("");
    setExploreOpen(true);
    setProgress(true);
    setReviewing(true);
    setConsent(false);
    setPersonal(recovery.personal);
    setEvent(recovery.event);
    restoreListeningPreferences();
    setSessionLanguage(recovery.language);
    setDurationLimit(listeningLimit);
    setElapsedSeconds(recovery.elapsed);
    if (db && owner) store.current = listeningStore(db,owner,recovery.revision);
    recordingStart.current=recovery.startedAt;
    draftId.current = recovery.id;
    segments.current = new Map(recovery.segments.map(s => [s.start_ms,s]));
    moments.current = recovery.moments;
    setMarked(recovery.moments);
    setTranscript({source:recovery.source,translation:recovery.translation});
  }

  function resetDraft() {
    setReviewing(false);
    store.current = null;
    setSync("idle");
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
    catch (error) {
      if (identity.current!==owner) return;
      if (error instanceof CommunicationError) {
        setMessage(error.status===429 ? t("Usage limit reached. Try again later.","Alcanzaste el límite de uso. Probá más tarde.")
          : error.status===413 ? t("This request exceeds the analysis limit.","La consulta supera el límite de análisis.")
          : error.status===404 ? t("A source is unavailable. Check your selection.","Una fuente no está disponible. Revisá tu selección.")
          : error.status===409 ? t("Finish this session first.","Primero finalizá esta sesión.")
          : t("Could not process your request.","No se pudo procesar la solicitud."));
      } else if(error instanceof TypeError) setMessage(t("Check your connection.","Revisá tu conexión."));
      else setMessage(error instanceof Error ? error.message : t("Please try again.","Volvé a intentarlo."));
    }
    finally { if(identity.current===owner) setBusy(false); }
  }

  const token = async () => {
    if(!owner || identity.current!==owner) return;
    const session=(await db?.auth.getSession())?.data.session;
    if(identity.current===owner && session?.user.id===owner) return session.access_token;
  };

  async function ai<T>(operation: string, payload: object, signal?: AbortSignal): Promise<T> {
    return (await communicationRequest("", { operation, ...payload }, token, signal)).json();
  }

  async function summarize(session: Session) {
    const { notes } = await ai<{ notes: Notes }>("summarize", { id: session.id });
    if(!notes?.summary?.trim()||!notes.title?.trim())throw Error(t("Retry the summary.","Reintentá el resumen."));
    if(identity.current!==owner) return;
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
    if (mode === "mic") {
      const writer = store.current ??= listeningStore(db,owner);
      try {
        await writer.write({id,language,...transcript,...latestExplore.current,segments:recorded,moments:moments.current},true);
      } catch {
        throw Error(t("Could not finalize. Check your connection and saved copy before retrying.","No se pudo finalizar. Revisá la conexión y la copia guardada antes de reintentar."));
      }
    } else {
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
    }
    const session = await readSavedSession(id);
    if (identity.current !== owner) return;
    if (!session.notes?.explore) throw new Error(t("Check the saved session before retrying.", "Revisá la sesión guardada antes de volver a intentar."));
    closeExplore();
    showSavedSession(session);
    try { await summarize(session); }
    catch (error) {
      setMessage(error instanceof CommunicationError && error.status === 413
        ? t("Transcript saved. This session exceeds the analysis budget.","Transcripción guardada. La sesión supera el límite de análisis.")
        : t("Session saved. Retry the summary in Memory.", "Sesión guardada. Podés volver a generar el resumen en Memoria."));
    }
  }

  async function checkpointConversation(snapshot: ConversationCheckpoint) {
    if (!db || !owner || identity.current!==owner) throw new Error(t("Check your session.","Revisá tu sesión."));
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
      if (identity.current!==owner || (error as { code?: string }).code !== "PGRST202") throw error;
      const source = recorded.map((segment) => segment.source).join("\n");
      const translation = recorded.map((segment) => segment.translation).join("\n");
      const saved = await persistMemory(db, { id, language, source, translation, segments: recorded });
      if (saved.error) throw saved.error;
      categorized = await db.from("puente_sessions").update({ kind: "conversation" }).eq("id", id).eq("owner_id",owner);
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
    if (!db || !owner || identity.current!==owner) return;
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
    if (!db || !owner || identity.current!==owner || !recorded.length) return;
    const id = crypto.randomUUID();
    const source = recorded.map((segment) => segment.source).join("\n");
    const translation = recorded.map((segment) => segment.translation).join("\n");
    const { error } = await persistMemory(db, { roomId, id, language: roomLanguage, source, translation, segments: recorded });
    if (error) throw new Error(t("Could not save the project. Check access and retry.", "No se pudo guardar el proyecto. Revisá el acceso y reintentá."));
    const session = await readSavedSession(id);
    showSavedSession(session);
    await perform(() => summarize(session));
  }

  async function processFinal(
    id: string,
    initial?: ExploreDraft,
    drain?: Promise<void>,
    writer?: ReturnType<typeof listeningStore>,
  ) {
    if (!db || !owner || identity.current !== owner || jobs.current.has(id)) return;
    const key = finalKey(owner, id);
    const client = db;
    const job = new AbortController();
    jobs.current.set(id, job);
    const valid = () => identity.current === owner && !job.signal.aborted;
    const mark = (state: (typeof jobStatus)[string]) => {
      if (valid()) setJobStatus((old) => ({ ...old, [id]: state }));
    };
    try {
      mark("saving");
      const finalize = async () => {
        await drain;
        if (!valid()) return;
        let snapshot = initial;
        if (!snapshot) {
          try {
            snapshot = readDraft(localStorage.getItem(key), isLanguage) ?? undefined;
          } catch {}
        }
        if (snapshot && (snapshot.id !== id || snapshot.autoAnalyze !== true)) throw Error("Missing consent");
        if (snapshot && snapshot.id === id) {
          if (
            auth?.user.is_anonymous &&
            snapshot.startedAt &&
            Date.parse(snapshot.startedAt) + 86400000 < Date.now()
          ) {
            localStorage.removeItem(key);
            throw Error("Guest copy expired");
          }
          if (!snapshot.source.trim() && !snapshot.translation.trim()) {
            localStorage.removeItem(key);
            setMessage(t("No speech was captured.", "No se capturó voz."));
            setJobStatus((old) => Object.fromEntries(Object.entries(old).filter(([k]) => k !== id)));
            return;
          }
          if (!writer) {
            const result = await client
              .from("puente_sessions")
              .select(conversationColumns)
              .eq("owner_id", owner)
              .eq("id", id)
              .maybeSingle();
            if (result.error || !valid()) throw Error();
            const row = result.data as unknown as Session | null;
            const prior = row && cloudDraft(row);
            if (prior && !includesCheckpoint(snapshot, prior)) throw Error("Conflicting checkpoint");
            if (!row && snapshot.revision) throw Error("Checkpoint removed");
            if (!row || prior) writer = listeningStore(client, owner, prior?.revision);
          }
          if (writer) await writer.write({ ...snapshot, autoAnalyze: true }, true);
        }
        if (!valid()) return;
        const session = await readSavedSession(id);
        if (!session.notes?.explore?.listening?.autoAnalyze) throw Error("Missing consent");
        mark("saved");
        try {
          localStorage.setItem(key, JSON.stringify({ id }));
        } catch {}
        setHistory((rows) =>
          [session, ...rows.filter((r) => r.id !== id)].sort((a, b) =>
            b.created_at.localeCompare(a.created_at),
          ),
        );
        setSelected((row) => (row?.id === session.id ? session : row));
        setRecovery((row) => (row?.id === session.id ? null : row));
        if (!session.notes.summary) {
          mark("analysis");
          await summarize(session);
        }
        if (!valid()) return;
        try {
          localStorage.removeItem(key);
        } catch {}
        mark("done");
      };
      if (navigator.locks) await navigator.locks.request(key, finalize);
      else await finalize();
    } catch {
      mark("failed");
    } finally {
      if (jobs.current.get(id) === job) jobs.current.delete(id);
    }
  }

  useEffect(() => {
    if (!owner || !online || !db) return;
    try {
      for (const key of queuedFinals(localStorage, owner)) {
        const id = key.slice(finalKey(owner).length);
        if (/^[a-f0-9-]{36}$/i.test(id)) void processFinal(id);
      }
    } catch {
      /* Storage unavailable. Finalized rows also retain the consent marker. */
    }
  }, [owner, online]);

  useEffect(() => {
    if (!online || historyState !== "ready") return;
    for (const row of history) {
      if (row.notes?.explore?.listening?.autoAnalyze && !row.notes.summary && !jobStatus[row.id])
        void processFinal(row.id);
    }
  }, [history, historyState, online]);

  function finish(warning?: string) {
    const end = capture.current;
    if (!end) return;
    capture.current = null;
    const controller = abort.current;
    abort.current = null;
    if (timer.current) clearTimeout(timer.current);
    acceptingSpeech.current = false;
    setRtcPlaying(false);
    setProcessing(false);
    audio.current?.pause();
    const id = draftId.current;
    const closed = detachRecording(segments, () => end.stop());
    const writer = store.current;
    const draining = closed.drain.finally(() => controller?.abort());
    if (progress && owner && db && id) {
      const snapshot: ExploreDraft = {
        id,
        language,
        ...latestExplore.current,
        ...data.current,
        segments: [],
        moments: moments.current,
        revision: writer?.revision(),
        startedAt: recordingStart.current,
        autoAnalyze: true,
      };
      const persist = () => {
        Object.assign(snapshot, closed.transcript());
        try {
          localStorage.setItem(finalKey(owner, id), JSON.stringify(snapshot));
        } catch {
          setMessage(
            t(
              "Local storage unavailable. Keep this tab open.",
              "Sin espacio local. Mantené esta pestaña abierta.",
            ),
          );
        }
      };
      persist();
      const drain = draining
        .catch(() => {
          if (identity.current === owner)
            setMessage(t("Some final words may be missing.", "Pueden faltar las últimas palabras."));
        })
        .finally(() => {
          if (identity.current === owner) persist();
        });
      void processFinal(id, snapshot, drain, writer ?? listeningStore(db, owner));
    } else void draining.catch(() => {});
    closeExplore();
    setStatus("idle");
    if (warning) setMessage(warning);
  }

  async function start(resume = false) {
    if (!audio.current || !consent || capture.current || active) return;
    setConsent(false);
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
    if (!resume) {
      resetDraft();
      recordingStart.current=new Date().toISOString();
      draftId.current = crypto.randomUUID();
    }
    recordingStart.current??=new Date().toISOString();
    const trackMap=segments.current;
    const foreground=()=>trackMap===segments.current && !controller.signal.aborted;
    const requestStart=performance.now();
    const prior = resume ? Math.max(elapsedSeconds*1000,...trackMap.keys()) : 0;
    if (prior>=durationLimit*1000) { setMessage(t("Session limit reached.","Se alcanzó el límite de la sesión.")); return; }
    setReviewing(false);
    setSessionLanguage(language);
    setMatching(false);
    setDetected("");
    elapsedCaptureMs.current = prior;
    setElapsedSeconds(Math.floor(prior/1000));
    setProcessing(false);
    setStatus("connecting");
    liveStarted.current = Date.now();
    const controller = new AbortController();
    abort.current = controller;
    timings.current=listeningTimings();
    setRtcPlaying(false);
    let fallback = !window.RTCPeerConnection;
    setSegmented(fallback);
    let detectedSource="";
    const detect = localLanguage(controller.signal,code=>{
      if (foreground() && sourceOverride==="auto" && isLanguage(code)) { detectedSource=code; setMatching(false); setDetected(code); }
    });
    try {
      localStorage.setItem("puente-listen:"+owner,JSON.stringify({language,source:sourceOverride,audio:audioOn,captions:sessionCaptions??preferences.captions}));
    } catch { /* The current session still works. */ }
    const remaining = durationLimit*1000-prior;
    const elapsed = () => Math.max(prior,latestExplore.current.elapsed*1000);
    const mic = await openMicrophone(controller.signal,inputDevice || undefined).catch(() => null);
    if (!mic) {
      if (!controller.signal.aborted) setMessage(t("Check microphone access.","Revisá el permiso del micrófono."));
      controller.abort();
      setStatus("idle");
      return;
    }
    timings.current.stage("capture",performance.now()-requestStart);
    const release = () => mic.getTracks().forEach(track=>track.stop());
    controller.signal.addEventListener("abort",release,{once:true});
    if (controller.signal.aborted) { release(); return; }
    let bridging = false;
    const timeline = () => {
      const ordered = [...trackMap.values()].sort((a,b)=>a.start_ms-b.start_ms);
      setTranscript({source:ordered.map(s=>s.source).join(""),translation:ordered.map(s=>s.translation).join("")},true);
    };
    const beginSegments = (offset = prior + (resume ? 1 : 0), buffer = false) => recordSegments(
      async (blob, startMs) => {
        if(foreground())setProcessing(true);
        try {
          const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(65000)]);
          if (!navigator.onLine) await new Promise<void>((resolve,reject)=>{
            const online = () => { signal.removeEventListener("abort",cancel); resolve(); };
            function cancel() { window.removeEventListener("online",online); reject(signal.reason); }
            window.addEventListener("online",online,{once:true});
            signal.addEventListener("abort",cancel,{once:true});
          });
          const {source,translation,sourceLanguage} = await audioSegment(blob,language,token,signal,"translate",sourceOverride==="auto"?undefined:sourceOverride,undefined,undefined,foreground()?data.current.source.slice(-400):undefined);
          if (controller.signal.aborted || !source.trim()) return;
          const start_ms=offset+startMs;
          if (trackMap.has(start_ms)) return;
          trackMap.set(start_ms,{start_ms,sourceLanguage:sourceLanguage || (sourceOverride==="auto"?undefined:sourceOverride),source:source+"\n",translation:translation+"\n"});
          if(!foreground()) return;
          timings.current.response("source");
          if (translation.trim()) timings.current.response("translation");
          if (sourceLanguage && (!buffer || bridging)) setDetected(sourceLanguage);
          if ((!buffer || bridging) && (audio.current && !pausedByUser.current && acceptingSpeech.current && audioEnabled.current) && shouldSpeak(source,translation,sourceLanguage || sourceOverride,language)) queueSpeech(translation,true);
          timeline();
        } finally { if(foreground())setProcessing(false); }
      },
      error=>{
        if(!foreground())return;
        const warning = error instanceof CommunicationError && error.status===429
          ? t("Audio translation limit reached.","Alcanzaste el límite de traducción de audio.")
          : t("Audio interrupted. Some fragments may be missing.","Audio interrumpido. Pueden faltar fragmentos.");
        if (buffer && !bridging) { setMessage(warning); return; }
        if (capture.current) void finish(warning);
        else setMessage(warning);
      },controller.signal,{context:outputContext(),inputStream:mic,maxPending:7,level:value=>{if(foreground())setMicLevel(value)},skipSilence:true,adaptive:true});
    try {
      liveStarted.current=Date.now();
      const player=audio.current;
      const cycle = fallback ? await beginSegments() : await listeningCycle({
        signal:controller.signal,renewalMs,online:()=>navigator.onLine,remainingMs:()=>remaining-(Date.now()-liveStarted.current),
        bridge:()=>beginSegments(Math.max(elapsed(),...Array.from(trackMap.keys(),x=>x+1)),true),
        notify(state) {
          if (!foreground()) {
            if(state==="gap" && identity.current===owner)setMessage(t("Some final words may be missing.","Pueden faltar las últimas palabras."));
            return;
          }
          bridging = state==="bridge" || state==="segments";
          setSegmented(bridging);
          setMatching(false);
          if(!bridging) setDetected(detectedSource);
          if (state==="bridge" || state==="renewed" || state==="gap") {
            stopPlayback();
            setRtcPlaying(false);
          }
          if (state==="lost") void finish(t("Capture interrupted.","Se interrumpió la captura."));
          else setMessage(state==="bridge" ? t("Reconnecting · buffering segments","Reconectando · capturando por segmentos")
            : state==="segments" ? t("Using segments while quota lasts.","Escuchando por segmentos mientras haya cuota.")
            : state==="delayed" ? t("Renewal unavailable. Current audio continues.","No se pudo renovar. Continúa el audio actual.")
            : state==="gap" ? t("Check captions near the interruption. Some words may be missing.","Revisá los subtítulos cerca del corte. Pueden faltar palabras.") : "");
        },
        connect:async(lost,signal)=>{
          let base = 0;
          let last=0;
          let draining=false;
          const connecting=performance.now();
          const peer=await listen(
            async () => (await ai<{value:string}>("live",{language},signal)).value,
            player,(side,delta)=>{
              if (!base || signal.aborted) return;
              if (foreground() && !draining && delta.trim()) {
                if (side==="source") detect(data.current.source.slice(-120)+delta);
                timings.current.response(side);
              }
              const start_ms=draining ? last || base : Math.max(last,base+Math.floor(Math.max(0,elapsed()-base)/15000)*15000);
              last=start_ms;
              const segment=trackMap.get(start_ms) ?? {start_ms,...blank};
              const updated={...segment,sourceLanguage:detectedSource || (sourceOverride==="auto"?undefined:sourceOverride),[side]:segment[side]+delta};
              trackMap.set(start_ms,updated);
              if(!foreground())return;
              if(!draining && sourceOverride==="auto" && !detectedSource && updated.translation.length>=18)
                setMatching(matchingTrack(updated.source,updated.translation));
              if (start_ms===Array.from(trackMap.keys()).at(-1)) {
                setTranscript({...data.current,[side]:data.current[side]+delta},true);
              } else timeline();
            },lost,signal,{context:outputContext(),inputStream:mic,standby:true,level:value=>{if(foreground())setMicLevel(value)},
              audioActivity:playing=>{
                if (!foreground() || draining || signal.aborted) return;
                if (playing) timings.current.response("audio");
                setRtcPlaying(playing);
              },
              outputBlocked:()=>{if(foreground() && audioEnabled.current) setOutputIssue(true);}});
          if(foreground())timings.current.stage("connect",performance.now()-connecting);
          return {...peer,drain(){ draining=true; return peer.drain(); },activate(paused:boolean) {
            base=Math.max(1,elapsed(),...Array.from(trackMap.keys(),x=>x+1));
            peer.activate(paused);
          }};
        },
      }).catch(async error=>{
        if (controller.signal.aborted) throw error;
        fallback=true;
        setMessage(t("Live translation unavailable. Listening in short sections.","La traducción en vivo no está disponible. Escuchando por tramos."));
        return beginSegments();
      });
      capture.current={
        pause(value) { mic.getAudioTracks().forEach(track=>{track.enabled=!value;}); cycle.pause(value); },
        async stop() { release(); await cycle.stop(); },
      };
      if (controller.signal.aborted) { capture.current = null; setStatus("idle"); return; }
      if (fallback) setSegmented(true);

      setConsent(false);
      void refreshMicrophones();
      setStatus("listening");
      timer.current = setTimeout(() => void finish(), remaining);
    } catch (error) {
      release();
      if (!controller.signal.aborted) {
        controller.abort();
        setMessage(t("Could not start listening. Check the microphone and connection.","No se pudo iniciar la escucha. Revisá el micrófono y la conexión."));
      }
      setStatus("idle");
    }
  }

  function updateVoice(enabled: boolean) {
    audioEnabled.current = enabled && !sameLanguage;
    setSessionAutoplay(enabled);
    try {
      const key="puente-listen:"+owner;
      localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)??"{}"),audio:enabled}));
    } catch { /* Keep the session preference in memory. */ }
    if (!enabled) stopPlayback();
    else {
      setOutputIssue(false);
      void unlockPlayback().catch(() => setOutputIssue(true));
    }
    if (audio.current) {
      audio.current.muted = !enabled || sameLanguage || segmented || pausedByUser.current;
      if (enabled && audio.current.srcObject) void audio.current.play().catch(() => setOutputIssue(true));
      if (!enabled) audio.current.pause();
    }
  }

  function updateLanguage(next: Language) { setSessionLanguage(next); }

  function switchView(next: View, sessionId?:string) {
    const current = areaAddress(new URL(location.href),next,sessionId);
    if (next==="connect" && view!=="connect") setConnectMode(appRoute(current).mode);
    setMessage("");
    questionRevision.current++;
    if (next !== view) {
      setCompare([]);
      setScope("session");
      setCitations([]);
      setAnswer("");
      setPartialAnswer(false);
      setEditingNotes(false);
      if((next==="memory" || next==="assistant") && !sessionId) setSelected(null);
    }
    if (next !== "live") {
      liveQuestionJob.current?.abort();
      setConsent(false);
      if(!draftId.current) setProgress(false);
    }
    if (current.href !== location.href) window.history.pushState(window.history.state, "", current);
    if (next !== "live" && view === "live" && !exploreOpen) {
      setSessionLanguage(null);
      setSourceOverride(null);
      setInputDevice(null);
      setSessionAutoplay(null);
      setSessionCaptions(null);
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
    setScope("session");
    setCompare([]);
    setSelected(item);
    setEditingNotes(false);
    setQuestion("");
    setAnswer("");
    setCitations([]);
    switchView(next,item.id);
    requestAnimationFrame(()=>panel.current?.querySelector<HTMLElement>(".memory-layout article")?.focus());
  }

  const outputWarning = outputIssue && <p role="status" className="notice">{describeVoiceError(outputIssue === true ? "voice_autoplay" : outputIssue, t)}</p>;
  const memoryView = view === "memory" || view === "assistant";
  const lockNavigation=active || busy || deleting || navigationLocked;
  const activeSection = navigation.find(([id]) => id === view)!;
  const displaySearch = search.trim().toLocaleLowerCase();
  const related=useMemo(()=>selected?relatedMemories(selected,history):[],[selected,history]);
  const visibleHistory=useMemo(()=>findMemories(history,category,search).sort((a,b)=>Date.parse(memoryTime(b))-Date.parse(memoryTime(a))),[history,category,search]);
  const latestMemory=historyState==="ready" && history.find(item=>!item.notes?.explore?.listening?.pending);
  const historyStatus=!db || (!auth && guestStatus!=="loading") ? <small>{t("Sign in to load memories.","Iniciá sesión para ver tus recuerdos.")}</small> : historyState==="loading" ? <small role="status">{t("Loading memories…","Cargando recuerdos…")}</small>
    : historyState==="error" ? <button onClick={()=>setRefreshHistory(n=>n+1)}>{t("Could not load memories. Retry","No se pudieron cargar los recuerdos. Reintentar")}</button> : null;
  const pendingMemory=useMemo(()=>selected && cloudDraft(selected),[selected]);

  return (
    <>
      <div className="workspace">
      <header className="product-header polished-header">
        <div className="brand-account">
          <button className="brand" onClick={() => switchView("home")} disabled={lockNavigation}>
            <img src="/icon.svg" alt="" width="31" height="31" /><span>PUENTE</span>
          </button>
        </div>
        <div className="header-actions">
          <button className="profile-button" onClick={() => { setSettingsSection("account"); switchView("settings"); }} disabled={lockNavigation}>
            {verified ? <><span className="profile-avatar" aria-hidden="true">{(profileName || auth?.user.email || "P").trim().slice(0, 2).toUpperCase()}</span>
              <span>{profileName || auth?.user.email?.split("@")[0] || t("Profile", "Perfil")}</span></>
              : t("Sign in", "Iniciar sesión")}
          </button>
        <button className="quiet icon-button" onClick={() => switchView("settings")} disabled={lockNavigation}
          aria-label={t("Settings", "Ajustes")}><Settings size={19} /></button></div>
      </header>
      <main className="main" id="main-content">
        <section className="content" ref={panel} tabIndex={-1} aria-label={t(activeSection[1], activeSection[2])}>
          <AreaNav view={view} go={switchView} disabled={lockNavigation} t={t}/>
          {!online && <p role="status" className="notice">{t("Offline. Reconnect to use communication services.", "Sin conexión. Reconectate para usar los servicios de comunicación.")}</p>}
          {view==="live" && !exploreOpen && Object.entries(jobStatus).slice(-5).map(([id,state])=>
            <div className="actions" key={id}><span role="status">{history.find(item=>item.id===id)?.notes?.title || t("Listening","Escucha")} · {
              state==="saving"?t("Saving…","Guardando…"):state==="saved"?t("Saved","Guardado"):state==="analysis"?t("Saved · preparing summary…","Guardado · resumen en preparación…"):state==="done"?t("Processing complete","Procesamiento completado"):t("Check your saved copy and retry","Revisá la copia y reintentá")}</span>
              {state==="failed"&&<button onClick={()=>void processFinal(id)}>{t("Retry","Reintentar")}</button>}</div>)}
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
              const session = latestMemory;
              if (!session || !homeQuestion.trim()) return;
              openSession(session, "assistant");
              setQuestion(homeQuestion.trim());
            }}>
              <Sparkles size={18} aria-hidden="true" />
              <label className="sr-only" htmlFor="home-question">{t("Question for your latest memory", "Pregunta sobre tu último recuerdo")}</label>
              <input id="home-question" value={homeQuestion} onChange={(event) => setHomeQuestion(event.target.value)} maxLength={1000}
                placeholder={t("Ask about your latest memory", "Preguntá sobre tu último recuerdo")} disabled={!latestMemory} />
              {latestMemory && <VoiceQuestion token={token} language={language} onText={setHomeQuestion} t={t} />}
              {latestMemory ? <button disabled={!homeQuestion.trim()}>{t("Continue", "Continuar")}</button>
                : <button type="button" onClick={() => switchView("assistant")}>{t("Assistant", "Asistente")}</button>}
            </form>
            <section className="surface stack">
              <div className="section-title"><h2>{t("Recent memories", "Recuerdos recientes")}</h2><button className="quiet" onClick={() => switchView("memory")}>{t("View all", "Ver todo")}</button></div>
              {auth?.user.is_anonymous && <p className="muted">{t("Clearing browser data can remove access to your guest history.", "Si borrás los datos del navegador, podés perder el acceso a tu historial de invitado.")}</p>}
              {historyStatus ?? (history.length ? history.slice(0, 4).map((item) => <button className="history-row" key={item.id} onClick={() => openSession(item)}>
                <span>{memoryTitle(item,t)}<small className="memory-origin">{memoryLabel(item,t)}</small></span><ArrowRight size={16} />
              </button>) : <p className="muted">{t("Your saved sessions will appear here.", "Tus sesiones guardadas van a aparecer acá.")}</p>)}
            </section>
          </div> : view === "settings" ? <SettingsExperience key={owner??"signed-out"}
            value={preferences} change={changePreferences} t={t} section={settingsSection} select={setSettingsSection} token={token}
            onOutputChange={applyOutput} version={packageInfo.version} diagnostics={process.env.NODE_ENV === "development"}
            account={<div className="stack"><h2>{t("Account", "Cuenta")}</h2>
              {verified && <div className="actions"><span className="profile-avatar" aria-hidden="true">{(profileName || auth?.user.email || "P").slice(0, 2).toUpperCase()}</span>
                <strong>{profileName || auth?.user.email?.split("@")[0]}</strong></div>}
              {auth?.user.is_anonymous && <p className="notice">{t("Guest access to new personal memories lasts 24 hours on this browser. Link your account to keep access.", "Como invitado accedés a los recuerdos nuevos durante 24 horas en este navegador. Vinculá tu cuenta para conservar el acceso.")}</p>}
              {db ? <ConnectionAccount onGuest={()=>switchView(new URLSearchParams(location.search).has("room")?"build":new URLSearchParams(location.search).has("connect")?"connect":"home")} key={owner+":"+verified} db={db} user={auth?.user} language={preferences.language} voice={preferences.voice} t={t}
                onNameChange={name=>{if(owner && identity.current===owner) setProfileName(name);}}
                onSignOut={async () => {
                  const { error } = await db.auth.signOut();
                  if (error) throw error;
                  setGuestStatus("loading");
                  retryGuest((value) => value + 1);
                }}
                applyPreferences={(nextLanguage, nextVoice) => owner && identity.current===owner && changePreferences({ language: nextLanguage, voice: nextVoice as Preferences["voice"] })} />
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
                if(identity.current!==auth.user.id) return;
                records.push(...data);
                if (data.length < 100) break;
              }
              downloadJson("puente-memory.json", records);
            } : undefined}
            deleteData={db && auth ? ()=>deleteMemories() : undefined}
          /> :
          view === "connect" ? <div className="stack connect-workspace">
              <div className="connect-back">
                <button className="quiet" disabled={lockNavigation} onClick={() => connectMode ? setConnectMode(null) : switchView("home")}><ArrowLeft size={17} />{connectMode === "local" ? t("Connect", "Conectar") : connectMode ? t("Modes", "Modalidades") : t("Home", "Inicio")}</button>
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
              </section> : connectMode === "local" ? <LocalConversation onLock={setNavigationLocked} key={auth.user.id} ownerId={auth.user.id} preferences={preferences} token={token} t={t} onCheckpoint={checkpointConversation} onSave={saveLocalConversation} onExit={() => setConnectMode(null)} />
                : <BuildRoom onLock={setNavigationLocked} key={`${auth.user.id}:${connectMode}`} db={db} userId={auth.user.id} ai={ai} t={t} defaultLanguage={language} preferences={preferences}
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
            </section> : view === "build" ? <BuildRoom guest={auth.user.is_anonymous} onLock={setNavigationLocked} key={`${view}:${auth.user.id}`} db={db} userId={auth.user.id} ai={ai} t={t} defaultLanguage={language} preferences={preferences} profileName={profileName} updatePreferences={changePreferences} onSave={saveRoomConversation} /> : view === "live" ? !exploreOpen ?
              <ExploreHome sessions={history} t={t} open={item => { const pending = cloudDraft(item); if (pending) reviewDraft(pending); else openSession(item); }} begin={beginExplore}
                recover={recovery ? () => reviewDraft(recovery) : undefined} discard={() => {
                  if (window.confirm(t("Delete the draft from this device?", "¿Eliminar el borrador de este dispositivo?"))) { discardRecovery(); setMessage(""); }
                }} />
              : <div className="explore-session stack" data-active={active}>
              <div className="explore-heading">
                {!active && <button className="quiet" disabled={busy || active} onClick={() => {
                  if ((canRecover || personal.trim()) && !window.confirm(t("Remove local draft? Cloud copies remain in Memory.", "¿Eliminar el borrador local? Las copias en la nube quedan en Memoria."))) return;
                  closeExplore(); setMessage("");
                }}><ArrowLeft size={17}/>{t("Explore","Explorar")}</button>}
                {(active || mode==="text") && <h2>{mode==="mic" ? event.name || t("Live session","Escucha en vivo") : t("Import text","Importar texto")}</h2>}
                {active && <time role="timer">{clockLabel(elapsedSeconds)} / {clockLabel(durationLimit)}</time>}
              </div>
              {mode==="text" && <><details className="explore-event"><summary>{event.name || t("Assign to an event or course","Asignar a un evento o curso")}</summary>
                <div className="explore-pair">
                  <label>{t("Name","Nombre")}<input disabled={busy} maxLength={100} value={event.name} onChange={e => setEvent({...event,name:e.target.value})}/></label>
                  <label>{t("Date","Fecha")}<input type="date" disabled={busy} value={event.date} onChange={e => setEvent({...event,date:e.target.value})}/></label>
                </div>
              </details>
              <label>{t("Receive in", "Quiero escuchar en")}<select value={language} disabled={active || busy || Boolean(draft.translation)} onChange={(e) => updateLanguage(e.target.value as Language)}>
                {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{new Intl.DisplayNames([preferences.locale],{type:"language"}).of(code) ?? name}</option>)}
              </select></label>
              </>}
              {mode==="mic" ? <>
                <div className="listening-hero">
                  <span ref={meter} className="signal-orb" aria-hidden="true"><AudioLines size={36}/></span>
                  {!active ? <><h2>{event.name || (canRecover ? t("Your session","Tu sesión") : t("Listen in your language","Escuchá en tu idioma"))}</h2>
                    <p>{canRecover ? t("Review the transcript or continue listening.","Revisá la transcripción o continuá escuchando.") : t("Follow a talk with translated captions or voice.","Seguí una charla con subtítulos o voz traducida.")}</p></>
                  : <div><strong>{displayLanguage(spoken)} → {displayLanguage(language)}</strong>
                    <p role="status">{sameLanguage ? t("Matching speech · captions only","Discurso coincidente · solo subtítulos")
                    : captionsRequired ? t("Captions only","Solo subtítulos") : voicePlaying || rtcPlaying ? t("Playing translation","Reproduciendo traducción") : t("Translated voice enabled","Voz traducida activada")}</p></div>}
                </div>
                {!active && <div className="listen-setup stack">
                  <div className="explore-pair"><label>{t("Receive in", "Quiero escuchar en")}<select value={language} disabled={active || busy || Boolean(draft.translation || (mode === "mic" && draft.source))} onChange={(e) => updateLanguage(e.target.value as Language)}>
                {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{new Intl.DisplayNames([preferences.locale],{type:"language"}).of(code) ?? name}</option>)}
              </select></label>

                    <label>{t("Audio","Audio")}<select disabled={busy} value={audioOn ? headphones ? "phones" : "system" : "silent"} onChange={e=>{
                      setHeadphones(e.target.value==="phones"); updateVoice(e.target.value!=="silent");
                    }}>
                      <option value="system">{t("Translated voice","Voz traducida")}</option>
                      <option value="phones">{t("Using headphones","Uso auriculares")}</option>
                      <option value="silent">{t("Captions only","Solo subtítulos")}</option>
                    </select></label>
                  </div>
                  {audioOn && <small>{sameLanguage ? t("Languages match. Only captions will be shown.","Los idiomas coinciden. Solo se mostrarán subtítulos.") : t("Connect your headphones and select them as your device output.","Conectá los auriculares y elegilos como salida en tu dispositivo.")}</small>}
                  <details><summary>{t("Session settings","Ajustes de sesión")}</summary><div className="stack">
                    <details className="explore-event"><summary>{event.name || t("Assign to an event or course","Asignar a un evento o curso")}</summary>
                <div className="explore-pair">
                  <label>{t("Name","Nombre")}<input disabled={busy} maxLength={100} value={event.name} onChange={e => setEvent({...event,name:e.target.value})}/></label>
                  <label>{t("Date","Fecha")}<input type="date" disabled={busy} value={event.date} onChange={e => setEvent({...event,date:e.target.value})}/></label>
                </div>
              </details>
              <label>{t("Source language", "Idioma de origen")}<select disabled={active || busy} value={sourceOverride} onChange={(event) => setSourceOverride(event.target.value as Language | "auto")}>
                  <option value="auto">{t("Detect automatically", "Detectar automáticamente")}</option>
                  {Object.entries(languages).map(([code, title]) => <option key={code} value={code}>{new Intl.DisplayNames([preferences.locale],{type:"language"}).of(code) ?? title}</option>)}
                </select></label>
                {inputDevices.length > 0 && <label>{t("Microphone", "Micrófono")}<select disabled={active || busy} value={inputDevice} onChange={(event) => setInputDevice(event.target.value)}>
                  <option value="">{t("System default", "Predeterminado del sistema")}</option>
                  {inputDevices.filter((device) => device.deviceId !== "default").map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t("Microphone", "Micrófono")} ${index + 1}`}</option>)}
                </select></label>}
                {!active && elapsedSeconds < listeningLimit && <label>{t("Automatic stop · total session time","Corte automático · tiempo total de sesión")}
                  <select value={durationLimit} disabled={busy} onChange={e=>setDurationLimit(Number(e.target.value))}>
                    {[1800,3600,7200,listeningLimit].filter(seconds=>seconds>elapsedSeconds).map(seconds=>
                      <option key={seconds} value={seconds}>{seconds/60} min</option>)}
                  </select>
                </label>}

                    <small>{t("Automatic renewal up to 3 hours. Usage is metered by minute. If live audio fails, short sections share a daily limit of 15 translations.","Renovación automática hasta 3 horas. Consumo por minuto. Si falla el audio en vivo, los tramos comparten un límite diario de 15 traducciones.")}</small>
                  </div></details>
                  {(!canRecover || progress && elapsedSeconds<listeningLimit) && <>
                    <label className="check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
                      {canRecover ? t("Everyone agrees to resume sending audio to OpenAI, save text privately and organize it with AI.","Todos aceptan retomar el envío de audio a OpenAI, guardar el texto y organizarlo con IA.") : t("Everyone agrees to send audio to OpenAI for translation. PUENTE does not save audio.","Todos aceptan enviar audio a OpenAI para traducirlo. PUENTE no guarda el audio.")}</label>
                    {!canRecover && <label className="check"><input type="checkbox" checked={progress} onChange={e=>setProgress(e.target.checked)}/>
                      {t("Save text privately and automatically organize it with AI on finish. Without this permission, finishing discards the text.","Guardar texto privado y organizarlo con IA al finalizar. Sin este permiso, al finalizar se descarta el texto.")}
                      {auth.user.is_anonymous && t(" Guest access lasts 24 hours on this browser."," El acceso de invitado dura 24 horas en este navegador.")}</label>}
                    <button className="primary listen-start" disabled={busy || !consent} onClick={()=>void start(canRecover)}><Headphones size={20}/>{canRecover ? t("Continue listening","Continuar escuchando") : t("Start listening","Comenzar a escuchar")}</button>
                  </>}
                </div>}
                {active && <div className="listen-state">
                  {segmented && <strong role="status">{t("Backup · delayed sections. Up to 15 shared translations per day.","Respaldo por tramos con demora. Hasta 15 traducciones diarias compartidas.")}</strong>}
                  {!progress ? <small>{t("Not saving","Sin guardado")}</small> : sync==="idle" && <small>{t("Waiting for text to save","Esperando texto para guardar")}</small>}
                  {progress && sync !== "idle" && <small role="status">{sync==="saved" ? t("Checkpoint in Supabase","Copia guardada en Supabase") : sync==="waiting" ? t("Syncing…","Sincronizando…") : t("Cloud checkpoint pending. Retrying.","Copia en la nube pendiente. Reintentando.")}</small>}
                {progress && checkpoint !== "idle" && <small role="status">{checkpoint === "saved" ? t("Draft saved on this device", "Borrador guardado en este dispositivo") : t("Could not save this draft locally.", "No se pudo guardar el borrador local.")}</small>}

                  {audioOn && preferences.translatedVolume===0 && <small>{t("Translated volume is zero. Raise it in Settings.","El volumen de traducción está en cero. Subilo en Ajustes.")}</small>}
                  {outputWarning}
                  {outputIssue && audioOn && !segmented && <button onClick={()=>updateVoice(true)}>{t("Enable sound","Habilitar sonido")}</button>}
                </div>}
                {active && <div className="actions explore-controls">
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
                    <button aria-pressed={audioOn && !sameLanguage} disabled={sameLanguage} onClick={()=>updateVoice(!audioOn)}>{audioOn && !sameLanguage ? t("Mute voice","Silenciar voz") : t("Enable voice","Activar voz")}</button>
                    <button aria-pressed={showCaptions} disabled={captionsRequired} onClick={()=>{
                      setSessionCaptions(!showCaptions);
                      try {
                        const key="puente-listen:"+owner;
                        localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)??"{}"),captions:!showCaptions}));
                      } catch { /* Keep the change in memory. */ }
                    }}>{t("Captions","Subtítulos")}</button>
                    <button disabled={marked.length >= 50} onClick={() => {
                      const mark = elapsedSeconds * 1000;
                      if (moments.current.at(-1) === mark) return;
                      moments.current = [...moments.current, mark];
                      setMarked(moments.current);
                    }}>{t("Highlight", "Destacar")}{marked.length ? " · "+marked.length : ""}</button>
                    <button className="end-listening" onClick={() => void finish()}>{t("Finish","Finalizar")}</button>
                  </>}
                  {status === "recovering" && <button className="end-listening" onClick={() => void finish()}>{t("Finish","Finalizar")}</button>}
                  <span role="status" className="muted">{status === "recovering" ? t("Reconnecting…", "Reconectando…") : status === "connecting" ? t("Connecting…", "Conectando…") : status === "finishing" ? t("Processing and saving…", "Procesando y guardando…") : status === "paused" ? t("Paused", "En pausa") : processing ? t("Translating…", "Traduciendo…") : status === "listening" ? t("● Listening", "● Escuchando") : ""}</span>
                </div>}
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
              {((mode==="mic" && (active || canRecover) && (!active || showCaptions)) || (mode==="text" && draft.translation)) &&
                <div className="transcripts explore-captions">
                  <div><h3>{sameLanguage ? t("Captions","Subtítulos") : t("Translation","Traducción")}</h3>
                    <p ref={captionsEnd} lang={language}>{(sameLanguage ? draft.source : draft.translation).slice(active ? -3200 : 0) || t("Waiting for speech…","Esperando que alguien hable…")}</p></div>
                  <details><summary>{t("Original transcript","Transcripción original")}</summary><p>{draft.source || "…"}</p></details>
                </div>}
              {(mode==="text" || active || canRecover) && <label className="explore-personal">{t("My notes","Mis notas")}<textarea disabled={busy} rows={2} maxLength={4000} value={personal} placeholder={t("Write down an idea or question…","Anotá una idea o pregunta…")} onChange={e=>setPersonal(e.target.value)}/></label>}
              {mode==="mic" && (active || canRecover) && <details className="listen-metrics">
                <summary>{t("Response times","Tiempos de respuesta")}</summary>
                <small>{t("Milliseconds. Captions, translation and audio from voice onset. Setup and queue measured separately.","Milisegundos. Subtítulos, traducción y audio desde el inicio de voz. Conexión y cola por separado.")}</small>
                {timings.current.report().map(row=><p key={row.key}>{row.key==="connect"?t("Connection","Conexión"):row.key==="capture"?t("Microphone","Micrófono"):row.key==="queue"?t("Playback queue","Cola de reproducción"):row.key==="audio" ? t("Audio","Audio") : row.key==="source" ? t("Captions","Subtítulos") : t("Translation","Traducción")} · {row.n ? "p50 "+row.p50+" · p95 "+row.p95+" · n="+row.n : t("No samples","Sin muestras")}</p>)}
              </details>}
              {mode === "mic" && (draft.source || draft.translation) && <form className="surface stack" onSubmit={(event) => {
                event.preventDefault();
                if (!liveQuestion.trim()) return;
                liveQuestionJob.current?.abort();
                const controller = new AbortController();
                liveQuestionJob.current = controller;
                setLiveQuestionBusy(true);
                setLiveAnswer("");
                const all=[...segments.current.values()].sort((a,b)=>a.start_ms-b.start_ms).map((row,position)=>({
                  text:row.source||row.translation,position,startMs:row.start_ms,sessionId:"live"
                }));
                const fragments=selectEvidence(all,liveQuestion,14500).slice(0,200);
                void ai<{answer:string;citations:Citation[];partial:boolean}>("ask_live",
                  {language,question:liveQuestion,fragments,partial:fragments.length<all.length},controller.signal).then(result=>{
                  if(controller.signal.aborted) return;
                  const refs=result.citations.map(c=>clockLabel(c.startMs/1000)).join(" · ");
                  setLiveAnswer([result.answer || t("Not enough evidence.","No hay evidencia suficiente."),
                    refs,result.partial ? t("Based on selected excerpts.","Basado en fragmentos seleccionados.") : ""].filter(Boolean).join("\n"));
                }).catch(() => {
                  if (!controller.signal.aborted) setLiveAnswer(t("Could not answer this question.", "No se pudo responder la pregunta."));
                }).finally(() => { if (liveQuestionJob.current === controller) setLiveQuestionBusy(false); });
              }}>
                <h3>{t("Ask about this talk", "Preguntá sobre la charla")}</h3>
                <label>{t("Question", "Pregunta")}<input required maxLength={1000} value={liveQuestion} onChange={(event) => setLiveQuestion(event.target.value)} /></label>
                <div><button disabled={liveQuestionBusy || !liveQuestion.trim()}>{liveQuestionBusy ? t("Working…", "Procesando…") : t("Ask", "Preguntar")}</button></div>
                {liveAnswer && <p role="status" className="whitespace-pre-wrap">{liveAnswer}</p>}
              </form>}
              {!active && (draft.translation || (mode === "mic" && draft.source)) && <div className="actions">
                <button className="primary" disabled={busy} onClick={() => void perform(save)}>{t("Save session", "Guardar sesión")}</button>
                <button disabled={busy} onClick={() => { if (window.confirm(t("Remove the local draft? Cloud copies remain in Memory.","¿Eliminar el borrador local? Las copias en la nube quedan en Memoria."))) closeExplore(); }}>{t("Discard", "Descartar")}</button>
              </div>}
            </div> : memoryView && <div className="memory-layout">
              <div className="memory-heading"><h2>{view === "assistant" ? t("Ask your assistant", "Preguntale al asistente") : t("Personal memory", "Memoria personal")}</h2>
                {view === "memory" && <p>{t("Your private records. Shared summaries stay in their spaces.", "Tus registros privados. Los resúmenes compartidos quedan en sus espacios.")}</p>}
                {view === "assistant" && <p>{t("Choose a session to ask questions or review opportunities and next steps.", "Elegí una sesión para hacer preguntas o revisar oportunidades y próximos pasos.")}</p>}
              </div>
              <div className="surface stack history">
                <label>{t("Search sessions", "Buscar sesiones")}<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                {historyStatus}
                {historyState==="ready" && history.length === 0 && <p className="muted">{t("Your saved sessions will appear here.", "Tus sesiones guardadas van a aparecer acá.")}</p>}
                {history.length>0 && <label>{t("Collection", "Colección")}<select value={category} onChange={(event) => setCategory(event.target.value as Collection)}>
                  <option value="all">{t("All", "Todo")}</option>
                  <option value="event">{t("Explore", "Explorar")}</option>
                  <option value="conversation">{t("Connect", "Conectar")}</option>
                  <option value="team">{t("Projects","Proyectos")}</option>
                  <option value="events">{t("Events","Eventos")}</option>
                  <option value="listening">{t("Listening sessions","Sesiones de escucha")}</option>
                  <option value="ideas">{t("Ideas","Ideas")}</option>
                  <option value="lessons">{t("Lessons","Aprendizajes")}</option>
                  <option value="actions">{t("Actions","Acciones")}</option>
                </select></label>}
                {(displaySearch || category !== "all") && visibleHistory.length === 0 && history.length > 0 && <p className="muted">{t("No matches in loaded memories.", "Sin coincidencias en los recuerdos cargados.")}</p>}
                {visibleHistory.map((item,index)=>{
                  const date=new Date(memoryTime(item));
                  const locale=es?"es":"en";
                  return <div className="memory-entry" key={item.id}>
                    {(!index||date.toDateString()!==new Date(memoryTime(visibleHistory[index-1])).toDateString())&&
                      <h3>{date.toLocaleDateString(locale,{dateStyle:"long"})}</h3>}
                    <button aria-pressed={selected?.id===item.id} disabled={busy} onClick={()=>openSession(item,view==="assistant"?"assistant":"memory")}>
                      <strong>{memoryTitle(item,t)}</strong>
                      <small>{[date.toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"}),memoryLabel(item,t),memoryDuration(item)].filter(Boolean).join(" · ")}</small>
                    </button>
                  </div>
                })}
                {moreHistory&&historyState==="ready"&&<button disabled={busy} onClick={()=>void perform(async()=>{
                  const page=await readHistoryPage(history.length);
                  if(identity.current!==owner) return;
                  setHistory(current=>[...new Map([...current,...page.items].map(row=>[row.id,row])).values()]);
                  setMoreHistory(page.more);
                })}>{t("Load older memories","Cargar recuerdos anteriores")}</button>}
              </div>
              {selected && <article tabIndex={-1} className="surface stack">
                <div><button disabled={busy} className="quiet" onClick={()=>switchView(selected.kind==="team"?"build":selected.kind==="conversation"?"connect":"live")}>
                  {memoryLabel(selected,t)} <ArrowRight size={15}/></button><h3>{memoryTitle(selected,t)}</h3>
                  <time className="muted" dateTime={memoryTime(selected)}>{new Date(memoryTime(selected)).toLocaleString(es ? "es" : "en")}</time>
                  {selected.notes?.classification && <p className="memory-topic">{selected.notes.classification}</p>}
                  {related.length>0 && <details><summary>{t("Names mentioned in this session","Nombres mencionados en esta sesión")}</summary>
                    {related.map(row=><button className="quiet" key={row.id} onClick={()=>openSession(row)}>{row.notes?.project?.name || row.notes?.explore?.event.name}<ArrowRight size={15}/></button>)}
                  </details>}
                  {selected.notes?.project && <p>{selected.notes.project.name}</p>}
                  {selected.notes?.explore?.listening && <p className="muted">{[memoryDuration(selected),[...new Set(selected.notes.explore.listening.segments.map(x=>x.sourceLanguage).filter(isLanguage))].map(displayLanguage).join(", "),displayLanguage(selected.language)].filter(Boolean).join(" · ")}</p>}
                  {selected.kind==="team"&&Array.isArray(selected.room_context)&&selected.room_context.length>0&&
                    <details><summary>{t("Project at the time of saving","Proyecto al momento de guardar")}</summary>
                      <ul>{selected.room_context.map((item,index)=>item&&typeof item.body==="string"?
                        <li key={index}><strong>{item.kind==="decision"?t("Decision","Decisión"):item.kind==="idea"?t("Idea","Idea"):item.done?t("Completed","Completada"):t("Task","Tarea")}</strong> · {item.body}</li>:null)}</ul>
                    </details>}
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
                      setEditClass(selected.notes?.classification??"");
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
                  const notes = { ...selected.notes!, classification:editClass.trim(), title: editTitle.trim(), summary: editSummary.trim() };
                  if (!notes.title || !notes.summary) return;
                  void perform(async () => {
                    const { error } = await db.from("puente_sessions").update({ notes }).eq("id", selected.id).eq("owner_id", auth.user.id).select("id").single();
                    if(identity.current!==owner) return;
                    if (error) throw error;
                    setSelected({ ...selected, notes });
                    setHistory((current) => current.map((item) => item.id === selected.id ? { ...item, notes } : item));
                    setEditingNotes(false);
                  });
                }}>
                  <label>{t("Title", "Título")}<input required maxLength={160} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} /></label>
                  <label>{t("Topic","Clasificación")}<input maxLength={100} value={editClass} onChange={e=>setEditClass(e.target.value)}/></label>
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
                </div> : selected.notes?.explore?.listening?.pending ? <p>{t("Draft · finalize in Explore","Borrador · finalizá en Explorar")}</p> : <div><button disabled={busy||jobs.current.has(selected.id)} onClick={() => void perform(() => summarize(selected))}>{busy ? t("Working…", "Procesando…") : t("Generate summary", "Generar resumen")}</button></div>}
                <details><summary>{t("Transcripts", "Transcripciones")}</summary><div className="transcripts">
                  <div><h4>{t("Translation", "Traducción")}</h4><p lang={selected.language}>{selected.translation || "…"}</p></div>
                  <div><h4>{t("Original", "Original")}</h4><p>{selected.source || "…"}</p></div>
                </div></details>
                {pendingMemory ? <button disabled={busy} onClick={()=>{
                  switchView("live");
                  if(!exploreOpen){
                    const local=recovery?.id===pendingMemory.id ? recovery : null;
                    if(local && local.source.startsWith(pendingMemory.source) && local.translation.startsWith(pendingMemory.translation))
                      reviewDraft({...local,revision:pendingMemory.revision});
                    else if(recovery && !recovery.revision && !local)
                      setMessage(t("Review the local draft before opening another.","Revisá el borrador local antes de abrir otro."));
                    else reviewDraft(pendingMemory);
                  }
                }}>{exploreOpen?t("Return to Explore","Volver a Explorar"):t("Review in Explore","Revisar en Explorar")}</button> :
                <form className="stack" onSubmit={(event) => {
                  event.preventDefault();
                  setAnswer("");
                  setCitations([]);
                  void perform(async () => {
                    const revision=++questionRevision.current;
                    const result = await ai<{answer:string;citations?:Citation[];partial?:boolean}>("ask", {id:selected.id,question,scope,...(scope==="selection"&&{ids:[selected.id,...compare]})});
                    if(identity.current!==owner || revision!==questionRevision.current) return;
                    setPartialAnswer(!!result.partial);
                    setAnswer(result.answer || t("Not enough evidence.","No hay evidencia suficiente."));
                    setCitations(result.citations ?? []);
                  });
                }}>
                  <label>{t("Sources","Fuentes")}
                    <select value={scope} disabled={busy} onChange={e=>{
                      setCompare([]);setScope(e.target.value as typeof scope);setAnswer("");setCitations([]);setPartialAnswer(false);
                    }}>
                      <option value="session">{t("This session","Esta sesión")}</option>
                      {selected.notes?.explore?.event.name && <option value="event">{t("This event","Este evento")}</option>}
                      {selected.kind==="event"&&<option value="library">{t("My saved Explore sessions","Mis sesiones guardadas de Explorar")}</option>}
                      {selected.kind==="team"&&selected.notes?.project?.id&&<option value="project">{t("Saved copies of this project","Copias guardadas de este proyecto")}</option>}
                      <option value="personal">{t("All my personal memories","Toda mi memoria personal")}</option>
                      <option value="selection">{t("Compare selected memories","Comparar recuerdos elegidos")}</option>
                    </select>
                    {scope!=="session" && <small>{t("Relevant excerpts from saved sessions are sent to OpenAI.","Se envían a OpenAI fragmentos de las sesiones guardadas.")}</small>}
                  </label>
                  {scope==="selection"&&<fieldset className="memory-sources stack" disabled={busy || historyState!=="ready"}>
                    <legend>{t("Current session + up to five others","Sesión actual y hasta cinco más")} · {compare.length+1}/6</legend>
                    <small>{t("Only excerpts of your saved transcripts are sent. Personal notes and live spaces are excluded.","Solo se envían fragmentos de tus transcripciones guardadas. Se excluyen las notas personales y los espacios en vivo.")}</small>
                    {history.filter(row=>row.id!==selected.id&&!row.notes?.explore?.listening?.pending).map(row=>
                      <label className="check" key={row.id}><input type="checkbox" checked={compare.includes(row.id)}
                        disabled={compare.length>=5&&!compare.includes(row.id)} onChange={e=>{
                          setCompare(e.target.checked?[...compare,row.id]:compare.filter(id=>id!==row.id));
                          setAnswer("");setCitations([]);setPartialAnswer(false);
                        }}/>{memoryLabel(row,t)} · {memoryTitle(row,t)} · {new Date(row.created_at).toLocaleString(preferences.locale)}</label>)}
                    {history.every(row=>row.id===selected.id||row.notes?.explore?.listening?.pending)&&<small>{t("Load or save another memory to compare.","Cargá o guardá otro recuerdo para comparar.")}</small>}
                  </fieldset>}
                  <label>{t("Question", "Pregunta")}<input required maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} /></label>
                  <div className="actions"><VoiceQuestion key={selected.id} token={token} language={selected.language} onText={setQuestion} t={t} />
                    <button className="primary" disabled={busy || !question.trim() || (scope==="selection"&&(!compare.length || historyState!=="ready"))}>{t("Ask", "Preguntar")}</button></div>
                </form>}
                {partialAnswer && answer && <small>{t("Based on selected excerpts.","Respuesta basada en una selección de fragmentos.")}</small>}
                {citations.length>0 && <details className="evidence-list"><summary>{t("Sources","Fuentes")} · {citations.length}</summary>
                  {citations.map(entry=><div key={entry.sessionId+":"+entry.position}>
                    <strong>{entry.title || memoryTitle(selected,t)}{entry.startMs>0&&" · "+clockLabel(entry.startMs/1000)}</strong>
                    {entry.sessionId!==selected.id&&<button disabled={busy} onClick={()=>void perform(async()=>{
                      const source=await readSavedSession(entry.sessionId);
                      if(identity.current===owner) openSession(source);
                    })}>{t("Open source","Abrir fuente")}</button>}
                    <p>{entry.excerpt || selected.notes?.explore?.listening?.segments[entry.position]?.source || t("Segment","Fragmento")+" "+(entry.position+1)}</p>
                  </div>)}
                </details>}
                {answer && <p className="notice whitespace-pre-wrap" role="status" lang={selected.language}>{answer}</p>}
                <div><button className="danger" disabled={busy} onClick={() => {
                  if (!window.confirm(t("Permanently delete this session and its pending copies on this device?", "¿Eliminar esta sesión y sus copias pendientes en este dispositivo de forma permanente?"))) return;
                  void perform(()=>deleteMemories(selected.id));
                }}>{t("Delete session", "Eliminar sesión")}</button></div>
              </article>}
            </div>}
        </section>
      </main>
      </div>
      <audio ref={audio} muted={!audioOn || (view==="live" && (sameLanguage || segmented || status==="paused"))} autoPlay playsInline />
    </>
  );
}
