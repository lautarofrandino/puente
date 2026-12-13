"use client";

import { useEffect, useRef, useState } from "react";
import { supportedVoices, type Preferences } from "../lib/preferences";
import ProjectBoard, { type Task, type Member } from "./project-board";
import TeamMemory from "./team-memory";
import RemoteCallStage from "./remote-call-stage";
import { membershipMonitor, mergeRoomFeed, roomSubscription, retryDelay, peerFromPresence, takeTranslatedTurns, invitationCode, roomErrorCode, type RoomPeer } from "../lib/remote-room";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowUpRight, Copy, Mic, Plus, Search, Send, Share2, Users, Volume2 } from "lucide-react";
import { describeBrowserVoice, describeVoiceError } from "../lib/voice-errors";
import { enqueueVoice, stopPlayback, unlockPlayback } from "../lib/playback";
import { audioSegment, CommunicationError } from "../lib/communication-client";
import { recordSegments } from "../lib/segment-capture";
import { isLanguage, languages, type Language } from "../lib/languages";

type Room = { id: string; name: string; owner_id: string; members?: number; total?: number; completed?: number; activity?: string; expires_at?: string | null; created_at?: string };
type RoomChannel = "general" | "voice";
type Message = { id: string; sender_id: string; body: string; created_at: string; channel?: RoomChannel; speaker_name?: string; allow_memory?: boolean };
type Translate = (en: string, es: string) => string;
type Ask = <T>(operation: string, payload: object, signal?: AbortSignal) => Promise<T>;

export function BuildRoom({ onLock, db, userId, ai, t, defaultLanguage, preferences, onSave, privateRoom = false, preferredChannel = "general", connectionMode, profileName, updatePreferences, onPrivateSave, guest = false }: {
  onLock?: (locked:boolean)=>void;
  db: SupabaseClient; userId: string; ai: Ask; t: Translate; privateRoom?: boolean;
  defaultLanguage: Language;
  preferences: Preferences;
  profileName?: string;
  updatePreferences?: (patch: Partial<Preferences>) => void;
  preferredChannel?: RoomChannel;
  guest?: boolean;
  connectionMode?: "remote" | "messages";
  onPrivateSave?: (roomId: string, language: Language, messages: { id: string; translation: string }[], snapshotId?: string) => Promise<void>;
  onSave: (roomId: string, language: Language, segments: { start_ms: number; source: string; translation: string }[]) => Promise<void>;
}) {
  const [voiceView, setVoiceView] = useState(false);
  const remote = privateRoom && (connectionMode === "remote" || voiceView);
  const invitationDialog = useRef<HTMLDialogElement>(null);
  const feedElement = useRef<HTMLDivElement>(null);
  const autoScroll = useRef(true);
  const [roomLoad, setRoomLoad] = useState<"loading" | "ready" | "error">("loading");
  const [reloadRooms, setReloadRooms] = useState(0);
  const remoteSnapshot = useRef<{ roomId: string; language: Language; id: string; sentCount: number; messages: Map<string, string> } | null>(null);
  const [remoteSave, setRemoteSave] = useState<"idle" | "saved" | "pending" | "final-only">("idle");
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const chatHidden = useRef(false);
  useEffect(() => {
    chatHidden.current = remote && !chatOpen;
    if (chatOpen || !remote) setUnread(0);
  }, [remote, chatOpen]);
  const entryDialog = useRef<HTMLDialogElement>(null);
  const micDialog = useRef<HTMLDialogElement>(null);
  const [speaking, setSpeaking] = useState(false);
  const speakingRef = useRef(false);
  const lastVoice = useRef(-Infinity);
  const [presenceError, setPresenceError] = useState(false);
  const lostAt = useRef<number | null>(null);
  const wasReady = useRef(false);
  const [presenceRetry, setPresenceRetry] = useState(0);
  const [resumeEpoch, setResumeEpoch] = useState(0);
  const [feedRetry, setFeedRetry] = useState(0);
  const verifyMembership=useRef<()=>void>(()=>{});
  const [accessUncertain,setAccessUncertain]=useState(false);
  const [offline, setOffline] = useState(false);
  const [peerAway, setPeerAway] = useState(false);
  const [peerGone, setPeerGone] = useState(false);
  const [stalled, setStalled] = useState(false);
  const attempts = useRef(0);
  const micLive = useRef(false);
  const sourceRef = useRef(preferences.source);
  const [peer, setPeer] = useState<RoomPeer>();
  useEffect(() => {
    if (!peer?.speaking) return;
    // A remote turn is capped at eight seconds. A lost silence event must not leave an active ring.
    const timer = setTimeout(() => setPeer(current => current && { ...current, speaking: false }), 8500);
    return () => clearTimeout(timer);
  }, [peer?.id, peer?.speaking]);

  const [rooms, setRooms] = useState<Room[]>([]);
  const [room, setRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [channel, setRoomChannel] = useState<RoomChannel>("general");
  const [supportsChannels, setSupportsChannels] = useState(false);
  const displayKey = privateRoom ? "puente-connect-display-name:" + userId : "puente-build-display-name:" + userId + ":" + (room?.id ?? "");
  const [displayName, setDisplayName] = useState("");
  const editedName = useRef(false);
  function editName(value: string) {
    editedName.current = true;
    setDisplayName(value);
    localStorage.setItem(displayKey, value);
  }
  useEffect(() => {
    if (!editedName.current) setDisplayName(localStorage.getItem(displayKey) ?? profileName ?? "");
  }, [displayKey, profileName]);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [preferredVoice, setPreferredVoice] = useState<string>(preferences.voice);
  const [allowMemory, setAllowMemory] = useState(false);
  const [memoryReady, setMemoryReady] = useState(false);
  const [memoryConsent, setMemoryConsent] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [delivery, setDelivery] = useState<"idle" | "sending" | "stored" | "error">("idle");
  const [receipts, setReceipts] = useState<Set<string>>(new Set());
  const acknowledged = useRef(new Set<string>());
  const [participants, setParticipants] = useState<string[]>([]);
  const meter = useRef<HTMLMeterElement>(null);
  const [voiceMetrics, setVoiceMetrics] = useState<Record<string, number>>({});
  const [online, setOnline] = useState<number | null>(null);
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [voiceState, setVoiceState] = useState<"idle" | "opening" | "recording" | "processing">("idle");
  const voiceAbort = useRef<AbortController | null>(null);
  const voiceStop = useRef<(() => Promise<void>) | null>(null);
  const voiceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [name, setName] = useState("");
  const [roomSettings, setRoomSettings] = useState(false);
  const [entryMode, setEntryMode] = useState<"create" | "join" | null>(null);
  const [searchRooms, setSearchRooms] = useState("");
  const [invite, setInvite] = useState("");
  const [issuedInvite, setIssuedInvite] = useState("");
  useEffect(() => {
    const dialog = invitationDialog.current;
    if (privateRoom && issuedInvite && dialog && !dialog.open) dialog.showModal();
  }, [issuedInvite, privateRoom]);
  const [message, setMessage] = useState("");
  const [panel,setPanel]=useState("voice");
  const [members,setMembers]=useState<Member[]>([]);
  const [livePeers,setLivePeers]=useState<Record<string,RoomPeer>>({});
  useEffect(()=>{
    if(!Object.values(livePeers).some(peer=>peer.speaking)) return;
    const timer=setTimeout(()=>setLivePeers(current=>Object.fromEntries(
      Object.entries(current).map(([id,peer])=>[id,{...peer,speaking:false}])
    )),8500);
    return ()=>clearTimeout(timer);
  },[livePeers]);
  useEffect(()=>{
    if (privateRoom || !room || editedName.current || localStorage.getItem(displayKey)) return;
    const alias=members.find(member=>member.user_id===userId)?.display_name;
    if(alias) setDisplayName(alias);
  },[members,room,privateRoom,userId,displayKey]);
  const [source,setSource]=useState<Message>();
  const [boardReady,setBoardReady]=useState(false);
  const [autoVoice, setAutoVoice] = useState(preferences.autoplay);
  const [playRate, setPlayRate] = useState(preferences.rate);
  const [playVolume, setPlayVolume] = useState(1);
  const [showVoiceCaptions, setShowVoiceCaptions] = useState(preferences.captions);
  const playPreferences = useRef({ rate: preferences.rate, volume: 1 });
  const [translationRunning, setTranslationRunning] = useState(false);
  const voiceEnabled = useRef(preferences.autoplay);
  const voiceBusy = useRef(false);
  const trackPresence = useRef<((name: string, language: Language, speaking: boolean) => void) | null>(null);
  const visibleName = useRef(displayName);
  const knownMessages = useRef<Set<string> | null>(null);
  const speakable = useRef(new Set<string>());
  const translationCall = useRef<AbortController | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [language, setLanguage] = useState<Language>(defaultLanguage);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translationError, setTranslationError] = useState(false);
  const [notice, setNotice] = useState("");
  const [summary, setSummary] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(()=>{
    onLock?.(busy || voiceState!=="idle");
    return ()=>onLock?.(false);
  },[onLock,busy,voiceState]);
  const runningAction = useRef(false);
  const [connected, setConnected] = useState(false);
  const inviteParam = privateRoom ? "connect" : "room";
  const kind = privateRoom ? "connection" : "team";
  const refreshRoom = useRef<() => Promise<void>>(async () => {});
  const translate = useRef(ai);
  const translateLabel = useRef(t);
  const lastRun = useRef(0);
  const presenceLanguage = useRef(language);

  useEffect(() => {
    if (!privateRoom || room) return;
    setLanguage(defaultLanguage);
    playPreferences.current.rate = preferences.rate;
    setPlayRate(preferences.rate);
    setPreferredVoice(preferences.voice);
    setAutoVoice(preferences.autoplay);
    setShowVoiceCaptions(preferences.captions);
    voiceEnabled.current = preferences.autoplay;
  }, [privateRoom, room, defaultLanguage, preferences.voice, preferences.rate, preferences.autoplay, preferences.captions]);

  function roomFailure(error: { code?: string } | null, label: string) {
    const code = roomErrorCode(error);
    const hint = code === "42P01" || code === "PGRST205" ? t("Room tables unavailable.", "Las tablas de salas no están disponibles.")
      : code === "42703" || code === "PGRST204" ? t("The temporary-room schema is incomplete.", "El esquema de salas temporales está incompleto.")
      : code === "PGRST202" || code === "42883" ? t("A room function is missing.", "Falta una función de salas.")
      : code === "42501" ? t("The database denied access.", "La base de datos denegó el acceso.")
      : t("Check your Supabase connection.", "Revisá la conexión con Supabase.");
    if (process.env.NODE_ENV === "development") console.warn("[Puente rooms]", { operation: label, code });
    return `${hint}${code ? ` (${code})` : ""}`;
  }

  useEffect(() => {
    const dialog = entryDialog.current;
    if (remote && entryMode && !room && dialog && !dialog.open) dialog.showModal();
    if ((!entryMode || room) && dialog?.open) dialog.close();
  }, [entryMode, remote, room]);

  useEffect(() => {
    micLive.current = voiceState === "recording";
    sourceRef.current = preferences.source;
    visibleName.current = displayName;
    presenceLanguage.current = language;
    trackPresence.current?.(displayName, language, speaking);
  }, [displayName, language, speaking, voiceState, preferences.source]);
  useEffect(() => { translate.current = ai; translateLabel.current = t; }, [ai, t]);
  useEffect(() => {
    const code = new URLSearchParams(location.search).get(inviteParam);
    if (code) { setInvite(code); if (privateRoom) setEntryMode("join"); }
  }, [inviteParam, privateRoom]);

  useEffect(() => {
    let mounted = true;
    setRoomLoad("loading");
    async function listRooms() {
      if (!privateRoom) {
        const projects=await db.from("puente_projects").select("*").order("activity",{ascending:false});
        if(!mounted) return;
        if(projects.data){setRooms(projects.data);setRoomLoad("ready");return;}
      }
      const result = await db.from("puente_rooms").select("id,name,owner_id,expires_at,created_at").eq("kind", kind).order("created_at", { ascending: false }).overrideTypes<Room[], { merge: false }>();

      if (!mounted) return;
      if (result.error) {
        setRoomLoad("error");
        setNotice(roomFailure(result.error, "list"));
      } else {
        setNotice("");
        setRoomLoad("ready");
        setRooms(result.data ?? []);
      }
    }
    void listRooms();
    return () => { mounted = false; };
  }, [db, kind, privateRoom, reloadRooms]);

  useEffect(() => {
    const speech = window.speechSynthesis;
    if (!speech) return;
    const refresh = () => setVoices(speech.getVoices());
    refresh();
    speech.addEventListener("voiceschanged", refresh);
    return () => speech.removeEventListener("voiceschanged", refresh);
  }, []);

  useEffect(() => () => {
    voiceAbort.current?.abort();
    translationCall.current?.abort();
    stopPlayback();
    if (voiceTimer.current) clearTimeout(voiceTimer.current);
  }, []);

  const presenceDown = presenceError || online === null;
  const recovering = !connected || presenceDown || accessUncertain;
  useEffect(() => {
    if (!room || !privateRoom) return;
    if (recovering || offline) {
      if (wasReady.current) lostAt.current ??= performance.now();
    } else {
      wasReady.current = true;
      if (lostAt.current !== null) {
        const reconnect = performance.now() - lostAt.current;
        lostAt.current = null;
        setVoiceMetrics(current => ({ ...current, reconnect }));
      }
    }
  }, [room, privateRoom, recovering, offline]);
  useEffect(() => {
    if (!room) return;
    let disposed=false;
    const resume = () => {
      if(disposed) return;
      setOffline(!navigator.onLine);
      if(!navigator.onLine){
        setAccessUncertain(true);
        setVoiceConsent(false);
        if(voiceBusy.current){
          cancelVoice();
          setNotice(translateLabel.current("Voice interrupted. Check history before retrying.","Voz interrumpida. Revisá el historial antes de reintentar."));
        }
        stopPlayback();
        return;
      }
      if(document.hidden) return;
      verifyMembership.current();
      setResumeEpoch(n => n + 1);
      if (!db.realtime.isConnected()) setFeedRetry(n => n + 1);
      if (!trackPresence.current) setPresenceRetry(n => n + 1);
      trackPresence.current?.(visibleName.current, presenceLanguage.current, speakingRef.current);
    };
    setOffline(!navigator.onLine);
    window.addEventListener("online", resume);
    window.addEventListener("offline", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    const { data } = db.auth.onAuthStateChange(event => {
      if (event === "TOKEN_REFRESHED") queueMicrotask(resume);
    });
    return () => {
      disposed=true;
      data.subscription.unsubscribe();
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [db, privateRoom, room]);

  useEffect(() => {
    if (!room || !recovering) {
      attempts.current = 0;
      setStalled(false);
      return;
    }
    const timer = setTimeout(() => setStalled(true), 20000);
    return () => clearTimeout(timer);
  }, [room, privateRoom, recovering]);

  useEffect(() => {
    if (!room || !recovering || offline) return;
    // Give the SDK's heartbeat and automatic rejoin time before replacing a stuck channel.
    const retry = setTimeout(() => {
      if (!document.hidden) {
        attempts.current++;
        if (!connected) setFeedRetry(n => n + 1);
        if (presenceDown && supportsChannels) setPresenceRetry(n => n + 1);
      }
    }, retryDelay(attempts.current));
    return () => clearTimeout(retry);
  }, [room, privateRoom, recovering, offline, connected, presenceDown, supportsChannels, feedRetry, presenceRetry, resumeEpoch]);

  useEffect(() => {
    if (!peerAway || !peer) { setPeerGone(false); return; }
    const timer = setTimeout(() => setPeerGone(true), 20000);
    return () => clearTimeout(timer);
  }, [peerAway, peer]);

  useEffect(() => {
    if (!room || !supportsChannels) return;
    let mounted = true;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const topic = `puente-presence:${room.id}`;
    const dispose = roomSubscription(db, topic, () => {
      const presence = db.channel(topic, { config: { private: true, presence: { key: userId, enabled: true } } })
        .on("presence", { event: "sync" }, () => {
          if (!mounted) return;
          const peers = presence.presenceState<RoomPeer>();
          setOnline(Object.keys(peers).length);
          if (!privateRoom) {
            const roster:Record<string,RoomPeer>={};
            for(const [id,entries] of Object.entries(peers)){
              const peer=peerFromPresence({[id]:entries},"",isLanguage);
              if(peer) roster[id]=peer;
            }
            setLivePeers(roster);
            return;
          }
          const other = peerFromPresence(peers, userId, isLanguage);
          setPeerAway(!other);
          if (other) {
            setPeer(previous => ({ ...other, name: other.name || (previous?.id === other.id ? previous?.name : undefined) }));
            setParticipants([other.name || translateLabel.current("Other participant", "Otra persona")]);
          }
        }).subscribe(status => {
          if (!mounted) return;
          revision++;
          clearTimeout(timer);
          if (status !== "SUBSCRIBED") {
            setPresenceError(true);
            setOnline(null);
            trackPresence.current = null;
            return;
          }
          trackPresence.current = (name, language, speaking) => {
            clearTimeout(timer);
            const current = ++revision;
            timer = setTimeout(() => {
              void presence.track({
                id: userId, name: name.trim().slice(0, 40), language, ...(privateRoom && { source: sourceRef.current }),
                speaking: micLive.current && speaking, muted: !micLive.current,
              }).then(result => {
                if (mounted && current === revision) setPresenceError(result !== "ok");
              }).catch(() => { if (mounted && current === revision) setPresenceError(true); });
            }, 100);
          };
          trackPresence.current(visibleName.current, presenceLanguage.current, speakingRef.current);
        });
      return () => db.removeChannel(presence);
    }, () => { setOnline(null); setPresenceError(true); });
    return () => { mounted = false; clearTimeout(timer); trackPresence.current = null; dispose(); };
  }, [db, room, supportsChannels, userId, privateRoom, presenceRetry]);

  useEffect(() => {
    if (!room) return;
    let mounted = true;
    let request = 0;
    let ready = false;
    let live = false;
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    function acceptMessages(rows: Message[]) {
      const known = knownMessages.current;
      if (known) {
        for (const row of rows) if (!known.has(row.id)) {
          known.add(row.id);
          if (chatHidden.current && row.sender_id !== userId && row.channel !== "voice") setUnread(value => value + 1);
          if (row.sender_id !== userId && voiceEnabled.current) speakable.current.add(row.id);
        }
      } else knownMessages.current = new Set(rows.map((row) => row.id));
    }
    function schedule() {
      if (scheduled) return;
      scheduled = setTimeout(() => { scheduled = undefined; void refresh(); }, 180);
    }
    async function refresh() {
      const current = ++request;
      const boardQuery = (columns: string) => db.from("puente_room_tasks").select(columns)
        .eq("room_id", room!.id).order("created_at",{ascending:false}).order("id").limit(100);
      const feedQuery = (columns: string) => db.from("puente_room_messages").select(columns)
        .eq("room_id", room!.id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
      const [extendedFeed, board, directory] = await Promise.all([
        feedQuery("id,sender_id,body,created_at,channel,speaker_name" + (privateRoom ? ",allow_memory" : "")),
        privateRoom ? Promise.resolve({ data: [], error: null }) : boardQuery("id,body,done,kind,is_decision,assigned_to,author_id,due_on,in_progress,message_id"),
        privateRoom ? null : db.rpc("puente_list_room_members",{p_room:room!.id}),
      ]);
      const firstFeed = privateRoom && extendedFeed.error?.code === "42703"
        ? await feedQuery("id,sender_id,body,created_at,channel,speaker_name") : extendedFeed;
      const feed = firstFeed.error?.code === "42703" ? await feedQuery("id,sender_id,body,created_at") : firstFeed;
      if (!mounted || current !== request) return;
      if(!board.error&&directory?.data) setBoardReady(true);
      if(directory?.data) setMembers(directory.data.map((m:{member_id:string;speaker_name:string|null})=>({user_id:m.member_id,display_name:m.speaker_name})));
      if(board.error?.code==="42703") setNotice(translateLabel.current("The project board needs the Build migration.","El tablero requiere la migración de Construir."));
      else if (feed.error || board.error || directory?.error) setNotice(translateLabel.current("Could not load room activity.", "No se pudo cargar la actividad de la sala."));
      if (feed.data) {
        const rows = (feed.data as unknown as Message[]).reverse();
        acceptMessages(rows);
        setMessages(current => mergeRoomFeed(current, rows));
        ready = true;
        setSupportsChannels(!firstFeed.error);
        if (privateRoom) setMemoryReady(!extendedFeed.error);
      }
      if (board.data) {
        setTasks(board.data as unknown as Task[]);
      }
    }
    refreshRoom.current = refresh;
    const filter = `room_id=eq.${room.id}`;
    const topic = `puente-build-${room.id}`;
    const dispose = roomSubscription(db, topic, () => {
      const channel = db.channel(topic)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "puente_room_messages", filter }, (event) => {
          if (!mounted) return;
          const row = event.new as Message;
          // A live insert can arrive before the initial history query finishes.
          if (!ready && !knownMessages.current) {
            if (row.sender_id !== userId && voiceEnabled.current) speakable.current.add(row.id);
            schedule();
          } else acceptMessages([row]);
          setMessages(current => mergeRoomFeed(current, [row]));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "puente_room_tasks", filter }, schedule)
        .subscribe((status) => {
          if (!mounted) return;
          live = status === "SUBSCRIBED";
          setConnected(live);
          if (live) schedule();
        });
      return () => db.removeChannel(channel);
    }, () => setConnected(false));
    const monitor=membershipMonitor(
      ()=>db.rpc("puente_room_member",{p_room:room.id}).abortSignal(AbortSignal.timeout(10000)),
      state=>{
        if(state==="denied"){
          cancelVoice();
          setRooms(entries=>entries.filter(entry=>entry.id!==room.id));
          enter(null);
          setNotice(translateLabel.current("You no longer have access to this room.","Ya no tenés acceso a esta sala."));
          return;
        }
        setAccessUncertain(state==="unknown" || !navigator.onLine);
        if(state==="allowed" && navigator.onLine) void refresh();
      }
    );
    verifyMembership.current=monitor.check;
    void monitor.check();
    const poll=setInterval(()=>{if(navigator.onLine) void monitor.check();},12000);
    return () => {
      mounted = false;
      monitor.dispose();
      verifyMembership.current=()=>{};
      refreshRoom.current = async () => {};
      clearInterval(poll);
      if (scheduled) clearTimeout(scheduled);
      dispose();
    };
  }, [db, room, userId, privateRoom, feedRetry]);

  useEffect(() => {
    if (!privateRoom || !room || !memoryReady || !messages.length) return;
    let active = true;
    let checking = false;
    const incoming = messages.filter((item) => item.sender_id !== userId).map((item) => item.id);
    const outgoing = messages.filter((item) => item.sender_id === userId).map((item) => item.id);
    async function syncReceipts() {
      if (checking) return;
      checking = true;
      try {
        const pending = incoming.filter((id) => !acknowledged.current.has(id));
        if (pending.length) {
          const { error } = await db.rpc("puente_acknowledge_connection", { p_room: room!.id, p_ids: pending });
          if (active && !error) for (const id of pending) acknowledged.current.add(id);
        }
        if (active && outgoing.length) {
          const { data, error } = await db.from("puente_connection_receipts").select("message_id").in("message_id", outgoing);
          if (active && !error) setReceipts(new Set(data.map((row) => row.message_id)));
        }
      } finally { checking = false; }
    }
    void syncReceipts();
    const interval = setInterval(() => { if (!document.hidden) void syncReceipts(); }, 4000);
    return () => { active = false; clearInterval(interval); };
  }, [db, privateRoom, room, memoryReady, messages, userId]);

  const visibleMessages = privateRoom ? messages : messages.filter((entry) => (entry.channel ?? "general") === (supportsChannels ? channel : "general"));
  const renderedMessages = visibleMessages;
  const lastTurn = visibleMessages.findLast(row => row.channel === "voice");
  const disconnected = offline || stalled;
  const stale = recovering || offline || peerAway;
  useEffect(() => {
    const feed = feedElement.current;
    if (feed && autoScroll.current) feed.scrollTop = feed.scrollHeight;
  }, [messages, translations, chatOpen, privateRoom, remote, panel]);
  const authorizedMessages = privateRoom ? messages.filter((entry) => entry.allow_memory === true) : [];
  const matchingVoices = voices.filter((entry) => entry.localService && entry.lang.toLowerCase().split("-")[0] === language);
  const pendingIds = messages.filter((entry) => entry.sender_id !== userId && !(entry.id in translations))
    .sort((a,b) => Number(speakable.current.has(b.id)) - Number(speakable.current.has(a.id)))
    .slice(0,8).map((entry) => entry.id).join(",");
  const playbackChoice = useRef(preferredVoice);
  useEffect(() => { playbackChoice.current = preferredVoice; }, [preferredVoice]);

  useEffect(() => {
    if (!room || offline || accessUncertain || !pendingIds || translationError || translationRunning) return;
    const run = lastRun.current;
    const ids = pendingIds.split(",");
    const controller = new AbortController();
    translationCall.current = controller;
    setTranslationRunning(true);
    const started = performance.now();
    void translate.current<{ translations: { id: string; text: string }[] }>("room_translate",
      { room: room.id, language, ids }, controller.signal).then(({ translations }) => {
        if (run !== lastRun.current || controller.signal.aborted) return;
        if (privateRoom) setVoiceMetrics((current) => ({ ...current, messageTranslationRoundTrip: performance.now() - started }));
        const byId = Object.fromEntries(translations.map(({ id, text }) => [id, text]));
        if (ids.some(id => !byId[id]?.trim())) throw new Error("Incomplete translation");
        setTranslations(current => ({ ...current, ...byId }));
      }).catch((error) => {
        if (run !== lastRun.current || controller.signal.aborted) return;
        setTranslationError(true);
        setNotice(error instanceof CommunicationError && error.status === 429
          ? translateLabel.current("Translation limit reached.", "Alcanzaste el límite de traducciones.")
          : translateLabel.current("Translation unavailable. Retry below.", "No se pudo traducir. Volvé a intentar."));
      }).finally(() => {
        if (translationCall.current === controller) {
          translationCall.current = null;
          if (!controller.signal.aborted) setTranslationRunning(false);
        }
      });
  }, [db, room, language, pendingIds, translationError, translationRunning, privateRoom, offline, accessUncertain]);

  useEffect(() => {
    if (!room || offline || accessUncertain || !autoVoice || !voiceEnabled.current) return;
    for (const id of speakable.current) {
      if (!messages.some(row => row.id === id)) speakable.current.delete(id);
    }
    for (const text of takeTranslatedTurns(speakable.current, translations, voiceBusy.current || voiceState !== "idle")) {
      const queued = performance.now();
      enqueueVoice({
        text, language, voice: playbackChoice.current, ...playPreferences.current,
        token: async () => (await db.auth.getSession()).data.session?.access_token,
        onPlaying: privateRoom ? active => {
          setPlaying(active);
          if (active) setVoiceMetrics(current => ({ ...current, playbackStart: performance.now() - queued }));
        } : undefined,
        onTiming: privateRoom ? timings => setVoiceMetrics(current => ({ ...current, ...timings })) : undefined,
        onFallback: code => setNotice(describeBrowserVoice(code, translateLabel.current)),
        onError: code => setNotice(describeVoiceError(code, translateLabel.current)),
      });
    }
  }, [db, room, translations, autoVoice, voiceState, language, privateRoom, messages, offline, accessUncertain]);

  function enableAudio() {
    void unlockPlayback().catch(() => setNotice(describeVoiceError("voice_autoplay", translateLabel.current)));
  }

  function changeAudio(enabled: boolean) {
    voiceEnabled.current = enabled;
    setAutoVoice(enabled);
    updatePreferences?.({ autoplay: enabled });
    if (enabled) enableAudio();
    else { speakable.current.clear(); stopPlayback(); }
  }

  useEffect(() => {
    if (!remote || !room || !memoryConsent || !memoryReady || !authorizedMessages.length) return;
    let active = true;
    const abort = new AbortController();
    let snapshot = remoteSnapshot.current;
    if (!snapshot || snapshot.roomId !== room.id || snapshot.language !== language) {
      snapshot = { roomId: room.id, language, id: crypto.randomUUID(), sentCount: 0, messages: new Map() };
      remoteSnapshot.current = snapshot;
    }
    const current = snapshot;
    const pending = authorizedMessages.filter((item) => !current.messages.has(item.id)).slice(0, Math.max(0, 100 - current.messages.size));
    const flush = async () => {
      for (let index = 0; index < pending.length; index += 8) {
        const batch = pending.slice(index, index + 8);
        const missing = batch.filter((item) => !translations[item.id]);
        const resolved = missing.length ? await translate.current<{ translations: { id: string; text: string }[] }>(
          "room_translate", { room: room.id, language, ids: missing.map((item) => item.id) }, abort.signal) : { translations: [] };
        if (!active) return;
        const byId = new Map(resolved.translations.map(({ id, text }) => [id, text]));
        for (const item of batch) {
          const text = translations[item.id] || byId.get(item.id);
          if (!text) throw new Error("Missing authorized translation.");
          current.messages.set(item.id, text);
        }
      }
      if (!active || current.messages.size <= current.sentCount) return;
      const sentCount = current.messages.size;
      const { error } = await db.rpc("puente_checkpoint_private_conversation", {
        p_room: room.id, p_id: current.id, p_language: language,
        p_messages: [...current.messages].slice(0, 100).map(([id, translation]) => ({ id, translation })),
      }).abortSignal(abort.signal);
      if (active && !error) current.sentCount = Math.max(current.sentCount, sentCount);
      if (active) setRemoteSave(error?.code === "PGRST202" ? "final-only" : error ? "pending" : "saved");
    };
    const timer = setTimeout(() => { void flush().catch(() => { if (active) setRemoteSave("pending"); }); }, 250);
    return () => { active = false; clearTimeout(timer); abort.abort(); };
  // Track the source set via messages; authorizedMessages is derived during render.
  }, [remote, room, memoryConsent, memoryReady, messages, language, translations, db]);

  function enter(next: Room | null) {
    lastRun.current++;
    translationCall.current?.abort();
    setTranslationRunning(false);
    knownMessages.current = null;
    speakable.current.clear();
    remoteSnapshot.current = null;
    setRemoteSave("idle");
    setUnread(0);
    if (!privateRoom) {
      editedName.current=false;
      setDisplayName(profileName??"");
    }
    setAccessUncertain(!!next);
    setRoom(next);
    setVoiceView(false);
    autoScroll.current = true;
    setChatOpen(false);
    setPeer(undefined);
    setPeerAway(false);
    setPeerGone(false);
    setIssuedInvite("");
    setMessages([]);
    setRoomChannel(privateRoom ? preferredChannel : "voice");
    setSupportsChannels(false);
    setOnline(null);
    setPresenceError(false);
    lostAt.current = null;
    wasReady.current = false;
    setVoiceMetrics({});
    setMessage("");
    setVoiceConsent(false);
    setAllowMemory(false);
    setMemoryReady(false);
    setMemoryConsent(false);
    setDelivery("idle");
    setRoomSettings(Boolean(next && !displayName.trim()));
    setReceipts(new Set());
    acknowledged.current.clear();
    setParticipants([]);
    stopPlayback();
    setPanel("voice");
    setSource(undefined);
    setLivePeers({});
    setMembers([]);
    setBoardReady(false);
    if (!privateRoom && !next) setReloadRooms(n=>n+1);
    setTasks([]);
    setTranslations({});
    setTranslationError(false);
    setNotice("");
    setSummary("");
    setQuestion("");
    setAnswer("");
    setSuggestions([]);
    setConnected(false);
  }

  async function run(action: () => Promise<void>) {
    if (runningAction.current) return;
    runningAction.current = true;
    setBusy(true);
    setNotice("");
    try { await action(); }
    catch (error) {
      setNotice(error instanceof CommunicationError
        ? error.status===429 ? t("Usage limit reached.","Alcanzaste el límite de uso.") : t("Service unavailable. Try again.","Servicio no disponible. Volvé a intentar.")
        : error instanceof Error ? error.message : t("Please try again.", "Volvé a intentar."));
    }
    finally { runningAction.current = false; setBusy(false); }
  }

  async function sendMessage(body: string, destination: RoomChannel) {
    if (!room) return;
    const payload: { room_id: string; body: string; channel?: RoomChannel; speaker_name?: string | null; allow_memory?: boolean } = supportsChannels
      ? { room_id: room.id, body, channel: destination, speaker_name: displayName.trim() || null }
      : { room_id: room.id, body };
    if (privateRoom && memoryReady) payload.allow_memory = allowMemory;
    const sentAt = performance.now();
    if (privateRoom) setDelivery("sending");
    try {
      const { error } = await db.from("puente_room_messages").insert(payload);
      if (error) throw new Error(t("Could not send your message.", "No se pudo enviar el mensaje."));
      if (privateRoom) {
        setDelivery("stored");
        setVoiceMetrics(current => ({ ...current, persist: performance.now() - sentAt }));
      }
    } catch (error) {
      if (privateRoom) {
        setDelivery("error");
        if (destination === "voice") {
          setMessage(current => current ? current : body);
          if (remote) { setRoomSettings(false); setChatOpen(true); }
        }
        throw new Error(t("Delivery unconfirmed. Check the history before retrying.", "Envío sin confirmar. Revisá el historial antes de volver a enviar."));
      }
      throw error;
    }
    await refreshRoom.current();
  }

  function resetVoiceLevel() {
    lastVoice.current = -Infinity;
    if (meter.current) meter.current.value = 0;
    speakingRef.current = false;
    setSpeaking(false);
  }

  function cancelVoice() {
    setVoiceConsent(false);
    voiceAbort.current?.abort();
    voiceAbort.current=null;
    if (voiceTimer.current) clearTimeout(voiceTimer.current);
    voiceStop.current = null;
    voiceBusy.current = false;
    setVoiceState("idle");
    resetVoiceLevel();
  }

  async function stopVoice() {
    const end = voiceStop.current;
    if (!end) return;
    voiceStop.current = null;
    if (voiceTimer.current) clearTimeout(voiceTimer.current);
    setVoiceState("processing");
    resetVoiceLevel();
    const job=voiceAbort.current;
    try { await end(); } finally {
      if(voiceAbort.current===job){
        job?.abort();
        setVoiceState("idle");
        voiceBusy.current = false;
        if (!remote) setVoiceConsent(false);
      }
    }
  }

  async function startVoice(authorized = voiceConsent) {
    if (!authorized || !supportsChannels || voiceState !== "idle") return;
    if(!navigator.onLine || accessUncertain){
      setNotice(t("Wait for the room to reconnect.","Esperá a que la sala vuelva a conectarse."));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      setNotice(t("Microphone is unavailable in this browser.", "El micrófono no está disponible en este navegador."));
      return;
    }
    stopPlayback();
    enableAudio();
    const started = performance.now();
    if (voiceBusy.current) return;
    voiceBusy.current = true;
    let spoke = false;
    const controller = new AbortController();
    voiceAbort.current = controller;
    setVoiceState("opening");
    setNotice("");
    try {
      const capture = await recordSegments(async (audio) => {
        spoke = true;
        let source: string;
        try {
          const result = await audioSegment(audio, language,
            async () => (await db.auth.getSession()).data.session?.access_token, controller.signal, "transcribe", preferences.source === "auto" ? undefined : preferences.source);
          source = result.source;
          if (privateRoom && !controller.signal.aborted) {
            const { translation: _unused, ...timings }: Record<string, number> = result.timings;
            setVoiceMetrics(current => ({ ...current, captureAndTranscription: performance.now() - started, ...timings }));
          }
        } catch (error) {
          if (controller.signal.aborted) throw error;
          const diagnostic = error instanceof CommunicationError ? error.diagnostic : undefined;
          const upstream = diagnostic && typeof diagnostic === "object" && "status" in diagnostic ? diagnostic.status : undefined;
          const code = diagnostic && typeof diagnostic === "object" && "code" in diagnostic ? diagnostic.code : undefined;
          if (error instanceof CommunicationError && error.status === 429)
            throw new Error(t("Puente transcription limit reached. Try again later.", "Alcanzaste un límite de transcripción de PUENTE. Probá más tarde."));
          if (code === "insufficient_quota" || code === "billing_hard_limit_reached")
            throw new Error(t("The transcription provider has no remaining quota.", "El proveedor de transcripción no tiene cuota disponible."));
          if (upstream === 429)
            throw new Error(t("Transcription is busy. Try again later.", "El proveedor está limitando las transcripciones. Probá más tarde."));
          if (upstream === 401 || upstream === 403)
            throw new Error(t("The provider denied access to transcription.", "El proveedor denegó el acceso a la transcripción."));
          throw new Error(error instanceof CommunicationError && error.status === 502
            ? t("Transcription service unavailable.", "El servicio de transcripción no está disponible.")
            : t("Could not transcribe your message.", "No se pudo transcribir tu mensaje."));
        }
        if (typeof source !== "string" || !source.trim()) throw new Error(t("No speech was detected.", "No se detectó voz."));
        if (!controller.signal.aborted) await sendMessage(source.trim().slice(0, 1200), "voice");
      }, (error) => {
        if (!controller.signal.aborted) {
          setNotice(error instanceof Error ? error.message : t("Could not process audio.", "No se pudo procesar el audio."));
          void stopVoice();
        }
      }, controller.signal, { deviceId: preferences.microphoneId, skipSilence: true, level: (level) => {
        if (meter.current) meter.current.value = level;
        const now = performance.now();
        if (level > .08) lastVoice.current = now;
        const active = now - lastVoice.current < 320;
        if (active !== speakingRef.current) { speakingRef.current = active; setSpeaking(active); }
      } });
      if (controller.signal.aborted) return;
      voiceStop.current = async () => {
        await capture.stop();
        if (!spoke && !controller.signal.aborted) setNotice(t("No speech detected. Try again.", "No se detectó voz. Volvé a intentar."));
      };
      voiceTimer.current = setTimeout(() => void stopVoice(), 8000);
      setVoiceState("recording");
    } catch (error) {
      if (!controller.signal.aborted) setNotice(error instanceof DOMException && error.name === "NotAllowedError"
        ? t("Microphone permission was denied.", "No se concedió permiso de micrófono.")
        : t("Could not open the microphone.", "No se pudo abrir el micrófono."));
      controller.abort();
      if(voiceAbort.current!==controller) return;
      voiceBusy.current = false;
      setVoiceState("idle");
    }
  }

  async function open(create: boolean) {
    if (autoVoice) enableAudio();
    await run(async () => {
      const code = invitationCode(invite, inviteParam);
      if (!create && !code) throw new Error(t("Enter a valid invitation link or code.", "Ingresá un enlace o código de invitación válido."));
      let roomId: string;
      let newCode: string | undefined;
      if (privateRoom && create) {
        const { data, error } = await db.rpc("puente_create_temporary_connection", { p_name: name.trim() });
        if (data?.limited) throw new Error(t("Conversation limit reached. Try again later.", "Alcanzaste el límite de conversaciones. Volvé a intentar más tarde."));
        if (error) throw new Error(roomFailure(error, "create"));
        if (typeof data?.room !== "string" || typeof data?.code !== "string") throw new Error(t("Could not create a conversation.", "No se pudo crear la conversación."));
        roomId = data.room;
        newCode = data.code;
      } else if (privateRoom) {
        const result = await db.rpc("puente_join_temporary_connection", { p_code: code });
        // Verified accounts can still join the older persistent conversations.
        const joined = !result.data && !guest ? await db.rpc("connection_join_room", { p_code: code, p_kind: kind }) : result;
        if (joined.error) throw new Error(roomFailure(joined.error, "join"));
        if (typeof joined.data !== "string") throw new Error(t("This invitation is unavailable, expired, or the conversation is full.", "La invitación venció, la conversación está completa o el enlace no está disponible."));
        roomId = joined.data;
      } else {
        const result = create ? await db.rpc(guest ? "puente_guest_team" : "puente_create_room", { p_name: name })
          : await db.rpc("puente_join_team", { p_code: code });
        if (result.error || typeof result.data !== "string") throw new Error(t("Could not open this room. Check the invite code or Supabase migration.", "No se pudo abrir la sala. Revisá el código o la migración de Supabase."));
        roomId = result.data;
      }
      const query = () => db.from("puente_rooms").select("id,name,owner_id,expires_at,created_at").eq("id", roomId);
      const roomResult = await query().eq("kind", kind).single().overrideTypes<Room, { merge: false }>();
      if (roomResult.error) throw new Error(roomFailure(roomResult.error, "open"));
      const data = roomResult.data;
      setRooms((current) => [data, ...current.filter((entry) => entry.id !== data.id)]);
      setName("");
      enter(data);
      if (remote) setEntryMode(null);
      if (newCode) setIssuedInvite(newCode);
      if (!create) {
        const url = new URL(location.href);
        if (url.searchParams.has(inviteParam)) {
          url.searchParams.delete(inviteParam);
          url.searchParams.delete("mode");
          history.replaceState(history.state, "", url);
        }
        setInvite("");
        setEntryMode(null);
      }
    });
  }

  const timingLabels: Record<string,string> = {
    reconnect: t("Last reconnection", "Última reconexión"),
    transcription: t("Transcription", "Transcripción"), segmentRoundTrip: t("Audio request", "Solicitud de audio"),
    captureAndTranscription: t("Capture and transcription", "Captura y transcripción"), persist: t("Message storage", "Guardado del mensaje"),
    messageTranslationRoundTrip: t("Translation request", "Solicitud de traducción"), speech_headers: t("Voice response", "Respuesta de voz"),
    speechRoundTrip: t("Voice download", "Descarga de voz"), decode: t("Audio decoding", "Decodificación de audio"),
    translation: t("Translation", "Traducción"), playbackStart: t("Queue to playback", "Desde la cola hasta la reproducción"),
  };
  const roomLocale = preferences.locale === "es" ? "es" : "en";
  const languageNames = new Intl.DisplayNames([preferences.locale], { type: "language" });
  const heading = privateRoom ? t("Private conversation", "Conversación privada") : t("Build together", "Construí en equipo");
  const roomMatches = rooms.filter((entry) => entry.name.toLocaleLowerCase().includes(searchRooms.trim().toLocaleLowerCase()));
  const invitationLink = (code: string) => {
    const link = new URL(privateRoom ? "/connect" : "/build", location.origin);
    link.searchParams.set(inviteParam, code);
    if (privateRoom && !remote) link.searchParams.set("mode", "messages");
    return link.toString();
  };
  const replay = (entry: Message) => translations[entry.id] && <button className="quiet" disabled={voiceState !== "idle"} aria-label={t("Play translated message", "Escuchar mensaje traducido")} onClick={() => {
                stopPlayback();
                enableAudio();
                enqueueVoice({ text: translations[entry.id], language, voice: preferredVoice, ...playPreferences.current,
                  token: async () => (await db.auth.getSession()).data.session?.access_token,
                  onPlaying: privateRoom ? setPlaying : undefined,
                  onTiming: privateRoom ? (timings) => setVoiceMetrics((current) => ({ ...current, ...timings })) : undefined,
                  onFallback: (code) => setNotice(describeBrowserVoice(code, t)),
                  onError: (code) => setNotice(describeVoiceError(code, t)),
                });
              }}>
                {t("Play", "Escuchar")}
              </button>;
  const InvitationContainer = privateRoom ? "dialog" : "div";
  const privateEntry = entryMode && <form className={remote ? "stack remote-entry-form" : "surface stack connect-entry-form"} onSubmit={(event) => { event.preventDefault(); void open(entryMode === "create"); }}>
    {entryMode === "create"
      ? <label>{t("Conversation name", "Nombre de la conversación")}<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /></label>
      : <label>{t("Invitation link or code", "Enlace o código de invitación")}<input value={invite} onChange={(event) => setInvite(event.target.value)} maxLength={500} required /></label>}
    <label>{t("Your name", "Tu nombre")}<input value={displayName} onChange={(event) => {
      editName(event.target.value);
    }} maxLength={40} required pattern={String.raw`.*\S.*`} autoComplete="nickname" placeholder={t("Visible name", "Nombre visible")} /></label>
    <>
      <label className="check"><input type="checkbox" checked={autoVoice} onChange={event => changeAudio(event.target.checked)} />{t("Listen to incoming translations automatically", "Escuchar automáticamente las traducciones recibidas")}</label>
      <label>{t("Receive in", "Recibir en")}<select value={language} onChange={event => { setLanguage(event.target.value as Language); updatePreferences?.({language: event.target.value as Language}); }}>
        {Object.entries(languages).map(([code, label]) => <option key={code} value={code}>{languageNames.of(code) ?? label}</option>)}
      </select></label>
      <label>{t("Voice", "Voz")}<select value={preferredVoice} onChange={event => { setPreferredVoice(event.target.value); updatePreferences?.({voice: event.target.value as Preferences["voice"]}); }}>
        {supportedVoices.map((voice) => <option key={voice} value={`openai:${voice}`}>{voice}</option>)}
      </select></label>
    </>
    <div className="actions">
      {remote && <button type="button" className="quiet" disabled={busy} onClick={() => setEntryMode(null)}>{t("Cancel", "Cancelar")}</button>}
      <button className="primary" disabled={busy || !displayName.trim() || !(entryMode === "create" ? name : invite).trim()}>
        {busy ? t("Opening…", "Abriendo…") : entryMode === "create" ? t("Create and get link", "Crear y obtener enlace") : t("Join", "Unirme")}
      </button>
    </div>
    {remote && notice && <p role="status" className="notice">{notice}</p>}
  </form>;

  return <div className={remote ? "stack connect-room remote-workspace" : privateRoom ? "stack connect-room" : "stack"}>
    {!room ? privateRoom ? <section className="connect-remote-entry stack">
      <div className="connect-intro"><h1>{connectionMode === "messages" ? t("Messages", "Mensajes") : t("Connect remotely", "Conectar a distancia")}</h1>
        {!remote && <p>{t("A private space for two. New conversations expire after 24 hours.", "Un espacio privado para dos. Las conversaciones nuevas vencen a las 24 horas.")}</p>}</div>
      <div className="connect-room-actions">
        <button className="primary" aria-expanded={entryMode === "create"} onClick={() => setEntryMode(entryMode === "create" ? null : "create")}><Plus size={18} />{remote ? t("New conversation", "Nueva conversación") : t("Create conversation", "Crear conversación")}</button>
        <button aria-expanded={entryMode === "join"} onClick={() => setEntryMode(entryMode === "join" ? null : "join")}><ArrowUpRight size={18} />{t("Join conversation", "Unirme a una conversación")}</button>
      </div>
      {remote ? <dialog className="connect-dialog remote-dialog" ref={entryDialog} onClose={() => setEntryMode(null)} onCancel={(event) => { if (busy) event.preventDefault(); }}
        aria-labelledby="remote-entry-title">
        <h2 id="remote-entry-title">{entryMode === "create" ? t("New conversation", "Nueva conversación") : t("Join conversation", "Unirme a una conversación")}</h2>
        {privateEntry}
      </dialog> : privateEntry}
      <section className="connect-inbox stack">
        <h2>{remote ? t("Recent conversations", "Conversaciones recientes") : t("Your conversations", "Tus conversaciones")}</h2>
        {roomLoad === "loading" && <p role="status" className="muted">{t("Loading conversations…", "Cargando conversaciones…")}</p>}
        {roomLoad === "error" && <div><button className="quiet" onClick={() => setReloadRooms((value) => value + 1)}>{t("Retry loading", "Volver a cargar")}</button></div>}
        {rooms.length > 0 && <label className="connect-search"><Search size={17} aria-hidden="true" /><input aria-label={t("Search conversations", "Buscar conversaciones")} placeholder={t("Search conversations", "Buscar conversaciones")} value={searchRooms} onChange={(event) => setSearchRooms(event.target.value)} /></label>}
        {roomMatches.length ? roomMatches.map((entry) => <button className="connect-conversation-row" key={entry.id} disabled={busy} onClick={() => { if (autoVoice) enableAudio(); enter(entry); }}>
          <span>{entry.name}<small> · {entry.expires_at ? t("Temporary", "Temporal") : t("Permanent", "Permanente")}</small>{remote && entry.created_at && <small> · {new Date(entry.created_at).toLocaleDateString(roomLocale)}</small>}</span><ArrowUpRight size={16} /></button>) : roomLoad === "ready" && <p className="muted">{searchRooms ? t("No matching conversations.", "No hay conversaciones que coincidan.") : t("Your conversations will appear here when you create or join one.", "Tus conversaciones van a aparecer acá cuando crees una o te unas.")}</p>}
      </section>
    </section> : <>
      <div className="section-title"><Users size={22} /><h2>{heading}</h2></div>
      {guest && <p className="muted">{t("Guest spaces and guest access last up to 24 hours. Contributions to other teams remain shared. Personal history depends on this browser.","Los espacios y accesos de invitado duran hasta 24 horas. Los aportes a otros equipos siguen compartidos. Tu historial personal depende de este navegador.")}</p>}
      <div className="team-grid">
        <form className="surface stack" onSubmit={(event) => { event.preventDefault(); void open(true); }}>
          <h3>{privateRoom ? t("Start a conversation", "Iniciá una conversación") : t("Create space", "Crear espacio")}</h3>
          <label>{t("Space name", "Nombre del espacio")}<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} /></label>
          <div><button className="primary" disabled={busy || !name.trim()}><Plus size={16} />{t("Create space", "Crear espacio")}</button></div>
        </form>
        <form className="surface stack" onSubmit={(event) => { event.preventDefault(); void open(false); }}>
          <h3>{t("Join a space", "Unite a un espacio")}</h3>
          <label>{t("Link or code", "Enlace o código")}<input value={invite} onChange={(event) => setInvite(event.target.value)} required maxLength={2048} /></label>
          <div><button disabled={busy || !invite.trim()}><ArrowUpRight size={16} />{t("Join room", "Unirme")}</button></div>
        </form>
      </div>
      <section className="surface stack">
        <div className="section-title"><h3>{t("My spaces","Mis espacios")}</h3><small>{t("Recent activity","Actividad reciente")}</small></div>
        <input type="search" aria-label={t("Search spaces","Buscar espacios")} placeholder={t("Search spaces","Buscar espacios")} value={searchRooms} onChange={e=>setSearchRooms(e.target.value)}/>
        {roomLoad==="loading"&&<small>{t("Loading…","Cargando…")}</small>}
        {roomLoad==="error"&&<button onClick={()=>setReloadRooms(n=>n+1)}>{t("Retry","Reintentar")}</button>}
        {roomLoad==="ready"&&!roomMatches.length&&<small>{searchRooms?t("No results","Sin resultados"):t("Create or join your first space.","Creá tu primer espacio o unite a uno.")}</small>}
        {roomMatches.map(entry=><button className="project-row" key={entry.id} disabled={busy} onClick={()=>{if(autoVoice) enableAudio();enter(entry)}}>
          <strong>{entry.name}</strong>{entry.activity&&<small>{entry.members} {t("members","integrantes")} · {entry.total?entry.completed+"/"+entry.total+t(" completed"," completadas"):t("No tasks","Sin tareas")} · {new Date(entry.activity).toLocaleString(roomLocale)}</small>}<ArrowUpRight size={16}/>
        </button>)}
      </section>
    </> : <>
      <div className={remote ? "call-layout" : privateRoom ? "inbox-layout" : "stack"} data-panel={chatOpen || roomSettings}>
      {privateRoom && !remote && <aside className="thread-list stack">
        <h3>{t("Conversations", "Conversaciones")}</h3>
        <input aria-label={t("Search conversations", "Buscar conversaciones")} placeholder={t("Search", "Buscar")} value={searchRooms} onChange={e => setSearchRooms(e.target.value)} />
        {roomMatches.map(entry => <button key={entry.id} aria-current={entry.id === room.id ? "page" : undefined} disabled={busy || voiceState !== "idle" || entry.id === room.id}
          onClick={() => { if (autoVoice) enableAudio(); enter(entry); }}>{entry.name}<small>{entry.expires_at ? t("Temporary", "Temporal") : t("Permanent", "Permanente")}</small></button>)}
        {!roomMatches.length && <small>{t("No matches", "Sin resultados")}</small>}
      </aside>}
      <div className="section-title team-heading">
        <div>{!remote && <button disabled={busy || voiceState !== "idle"} onClick={() => enter(null)}>{privateRoom ? t("End and go back", "Finalizar y volver") : t("My spaces", "Mis espacios")}</button>}<h2>{room.name}</h2>{!privateRoom && room.expires_at && <small>{t("Expires","Vence")} · {new Date(room.expires_at).toLocaleString(roomLocale)}</small>}</div>
        {privateRoom && !remote && <button disabled={voiceState !== "idle" || busy} onClick={() => { if (autoVoice) enableAudio(); setVoiceView(true); setRoomSettings(false); }}>{t("Voice turns", "Conversar por voz")}</button>}
        {room.owner_id === userId ? <>
          {!privateRoom && <small>{t("New links also admit guests.","Los enlaces nuevos también permiten invitados.")}</small>}
          {privateRoom && <button className="quiet" onClick={() => invitationDialog.current?.showModal()}><Users size={17}/>{t("Invite", "Invitar")}</button>}
          <InvitationContainer ref={(node: HTMLElement | null) => { invitationDialog.current = node instanceof HTMLDialogElement ? node : null; }} className={privateRoom ? "connect-dialog remote-dialog invite-sheet" : "actions"} aria-label={t("Invitations", "Invitaciones")}>
          {privateRoom && <div className="stack">
            <div className="section-title"><h2>{t("Invite someone", "Invitar a una persona")}</h2><button onClick={() => invitationDialog.current?.close()}>{t("Close", "Cerrar")}</button></div>
            {room.expires_at && <small>{t("Expires", "Vence")} · {new Date(room.expires_at).toLocaleString(roomLocale)}</small>}
            {issuedInvite ? <>
              <label>{t("Private link", "Enlace privado")}<input readOnly value={invitationLink(issuedInvite)} onFocus={e => e.currentTarget.select()} /></label>
              <label>{t("Access code", "Código de acceso")}<input readOnly value={issuedInvite} onFocus={e => e.currentTarget.select()} /></label>
            </> : <p>{t("Generate a new link to share it.", "Generá un enlace nuevo para compartirlo.")}</p>}
            <small>{t("Renewing invalidates previous links.", "Al renovar se invalidan los enlaces anteriores.")}</small>
          </div>}
          <div className="actions">
          <button disabled={busy} onClick={() => void run(async () => {
            const { data, error } = !privateRoom ? await db.rpc("puente_team_invite", {p_room:room.id,p_issue:true}) : room.expires_at ? await db.rpc("puente_manage_temporary_invite", { p_room: room.id, p_issue: true }) : await db.rpc("connection_issue_invite", { p_room: room.id });
            if (error || typeof data !== "string") throw new Error(t("Could not create an expiring invitation. Check the migration.", "No se pudo crear la invitación con vencimiento. Revisá la migración."));
            setIssuedInvite(data);
            setNotice(room.expires_at ? privateRoom ? t("The link expires with the conversation.", "El enlace vence con la conversación.") : t("The link expires with the space.","El enlace vence con el espacio.") : t("Invite created. It expires in 24 hours.", "Invitación creada. Vence en 24 horas."));
          })}>{t("New invite", "Nueva invitación")}</button>
          {issuedInvite && typeof navigator !== "undefined" && "share" in navigator && <button disabled={busy} onClick={() => void run(async () => {
            try { await navigator.share({ title: room.name, url: invitationLink(issuedInvite) }); }
            catch (error) { if (!(error instanceof DOMException) || error.name !== "AbortError") throw new Error(t("Could not share the invitation.", "No se pudo compartir la invitación.")); }
          })}><Share2 size={16} />{t("Share", "Compartir")}</button>}
          {issuedInvite && <button disabled={busy} onClick={() => void run(async () => {
            try { await navigator.clipboard.writeText(invitationLink(issuedInvite)); }
            catch { throw new Error(t("Select and copy the link manually.", "Seleccioná y copiá el enlace manualmente.")); }
            setNotice(t("Invite link copied.", "Enlace de invitación copiado."));
          })}><Copy size={16} />{t("Copy invite", "Copiar invitación")}</button>}
          <button disabled={busy} onClick={() => void run(async () => {
            const { error } = !privateRoom ? await db.rpc("puente_team_invite", {p_room:room.id,p_issue:false}) : room.expires_at ? await db.rpc("puente_manage_temporary_invite", { p_room: room.id, p_issue: false }) : await db.rpc("connection_revoke_invites", { p_room: room.id });
            if (error) throw new Error(roomFailure(error, "revoke"));
            setIssuedInvite("");
            setNotice(t("Invites revoked.", "Invitaciones revocadas."));
          })}>{t("Revoke invites", "Revocar invitaciones")}</button>
          </div>
          {privateRoom && notice && <p role="status">{notice}</p>}
          </InvitationContainer>
        </> : (!remote || roomSettings) && <button disabled={busy || voiceState !== "idle"} onClick={() => void run(async () => {
          if (!window.confirm(t("Leave this room?", "¿Salir de esta sala?"))) return;
          const { error } = await db.rpc("connection_leave_room", { p_room: room.id });
          if (error) throw new Error(roomFailure(error, "leave"));
          setRooms((current) => current.filter((entry) => entry.id !== room.id));
          enter(null);
        })}>{t("Leave room", "Salir de la sala")}</button>}
      </div>
      {!privateRoom&&issuedInvite&&<label>{t("Invitation link · 24 hours","Enlace de invitación · 24 horas")}<input readOnly onFocus={e=>e.target.select()} value={invitationLink(issuedInvite)}/><code>{issuedInvite}</code></label>}
      {accessUncertain&&!disconnected&&<small className="connection-warning" role="status">{t("Checking room access…","Verificando acceso a la sala…")}</small>}
      {disconnected && <p className="connection-warning" role="status">{t("Disconnected", "Sin conexión")} <button onClick={() => { setPresenceError(true); setConnected(false); setPresenceRetry(value => value + 1); setFeedRetry(value => value + 1); }}>{t("Reconnect", "Reconectar")}</button></p>}
      {remote && <>
        <RemoteCallStage key={room.id} self={{ name: displayName.trim(), language, speaking, muted: voiceState !== "recording", source: preferences.source === "auto" ? undefined : preferences.source }} peer={peer && { ...peer, name: peer.name || messages.findLast(row => row.sender_id === peer.id)?.speaker_name }} connected={connected && !accessUncertain}
          unread={unread} disconnected={disconnected} peerAway={stale} peerGone={peerGone}
          presenceReady={!presenceDown} voiceState={voiceState} autoplay={autoVoice} captions={showVoiceCaptions} chat={chatOpen} settings={roomSettings} t={t}
          microphone={() => {
            if (voiceState === "recording") { void stopVoice(); return; }
            if (voiceState === "opening") { cancelVoice(); return; }
            if (!supportsChannels) { setNotice(t("Voice turns require the room audio migration.", "Los turnos de voz requieren la migración de audio de salas.")); return; }
            if (offline) { setNotice(t("Reconnect to send a voice turn.", "Volvé a conectarte para enviar un turno de voz.")); return; }
            if (voiceConsent) void startVoice();
            else micDialog.current?.showModal();
          }}
          toggleAutoplay={() => changeAudio(!autoVoice)}
          toggleCaptions={() => { setShowVoiceCaptions(!showVoiceCaptions); updatePreferences?.({captions: !showVoiceCaptions}); }} toggleChat={() => { autoScroll.current = true; setChatOpen(!chatOpen); setRoomSettings(false); }}
          toggleSettings={() => { setRoomSettings(!roomSettings); setChatOpen(false); }}
          end={() => {
            cancelVoice();
            if (voiceView && !memoryConsent) { stopPlayback(); setVoiceView(false); setRoomSettings(false); setChatOpen(false); return; }
            const snapshot = remoteSnapshot.current;
            if (!memoryConsent || !onPrivateSave || !authorizedMessages.length) { enter(null); return; }
            void run(async () => {
              const entries = new Map(snapshot?.language === language ? snapshot.messages : []);
              const missing = authorizedMessages.filter((entry) => !entries.has(entry.id)).slice(0, Math.max(0, 100 - entries.size));
              for (let index = 0; index < missing.length; index += 8) {
                const batch = missing.slice(index, index + 8);
                const ids = batch.filter(({ id }) => !translations[id]).map(({ id }) => id);
                const response = ids.length ? await ai<{ translations: { id: string; text: string }[] }>("room_translate", { room: room.id, language, ids }) : { translations: [] };
                const returned = new Map(response.translations.map(({ id, text }) => [id, text]));
                for (const { id } of batch) {
                  const translated = translations[id] || returned.get(id);
                  if (!translated) throw new Error(t("Translation is pending. Try ending again.", "La traducción sigue pendiente. Volvé a finalizar."));
                  entries.set(id, translated);
                }
              }
              const checkpointId = snapshot?.language === language && remoteSave !== "final-only" ? snapshot.id : undefined;
              await onPrivateSave(room.id, language, [...entries].slice(0, checkpointId ? 100 : 50).map(([id, translation]) => ({ id, translation })), checkpointId);
            });
          }}>
          <div className="call-caption" aria-live="polite">
            {lastTurn && showVoiceCaptions && <>
              <small>{lastTurn.sender_id === userId ? t("You", "Vos") : lastTurn.speaker_name || peer?.name || t("Other participant", "Otra persona")}</small>
              <p lang={translations[lastTurn.id] ? language : undefined}>{lastTurn.sender_id === userId ? lastTurn.body : translations[lastTurn.id] || (translationError ? t("Translation unavailable", "Traducción no disponible") : t("Translating…", "Traduciendo…"))}</p>
              {lastTurn.sender_id !== userId && <details><summary>{t("Original", "Original")}</summary><p>{lastTurn.body}</p></details>}
            </>}
            {lastTurn && replay(lastTurn)}
            {!lastTurn && showVoiceCaptions && <small>{t("Your translated turns will appear here.", "Acá vas a ver los turnos traducidos.")}</small>}
            {playing && <button className="quiet" onClick={stopPlayback}>{t("Stop audio", "Detener audio")}</button>}
            {preferences.translatedVolume === 0 && <small>{t("Volume is zero", "El volumen está en cero")}</small>}
          </div>
        </RemoteCallStage>
        <dialog ref={micDialog} className="connect-dialog remote-dialog" aria-labelledby="remote-mic-title">
          <h2 id="remote-mic-title">{t("Enable microphone?", "¿Activar micrófono?")}</h2>
          <p>{t("PUENTE sends this turn for transcription and shares its text with the other participant.", "PUENTE envía este turno para transcribirlo y comparte el texto con la otra persona.")}</p>
          <div className="actions"><button onClick={() => micDialog.current?.close()}>{t("Cancel", "Cancelar")}</button>
            <button className="primary" onClick={() => { micDialog.current?.close(); setVoiceConsent(true); void startVoice(true); }}>
              {t("Allow and speak", "Permitir y hablar")}
            </button></div>
        </dialog>
      </>}
      {!privateRoom&&<nav className="project-nav">
        {Object.entries({voice:t("Room","Sala"),general:"Chat",idea:t("Ideas","Ideas"),task:t("Tasks","Tareas")}).map(([key,label])=>
          <button key={key} aria-pressed={panel===key} disabled={busy||voiceState!=="idle"} onClick={()=>{
            setPanel(key);setSource(undefined);autoScroll.current=true;
            if(key==="general"||key==="voice")setRoomChannel(key);
          }}>{label}</button>)}
      </nav>}
      {!privateRoom&&panel==="voice"&&<section className="surface stack">
        <h3>{t("Voice turns · up to 8 seconds","Voz por turnos · hasta 8 segundos")}</h3>
        <div className="actions">{members.map(member=>{
          const peer=online!==null&&!offline&&!presenceError?livePeers[member.user_id]:undefined;
          const name=peer?.name||member.display_name||member.user_id.slice(0,6);
          return <div key={member.user_id} className="project-peer"><b data-active={!!peer?.speaking}>{name.slice(0,1).toUpperCase()}</b>
            <span>{name}{member.user_id===userId?t(" (you)"," (vos)"):""}<small>{peer?.language?languageNames.of(peer.language):""} {peer?.speaking?t("Speaking","Hablando"):peer?t("Online","En línea"):""}</small></span></div>
        })}</div>
        <button onClick={stopPlayback}>{t("Stop audio","Detener audio")}</button>
      </section>}
      <div className={privateRoom ? "team-grid team-grid--private" : "stack"}>
        {(privateRoom||panel==="general"||panel==="voice")&&<section className="surface stack">
          {remote && (chatOpen || roomSettings) && <div className="section-title panel-title"><h3>{chatOpen ? t("Chat and history", "Chat e historial") : t("Settings", "Ajustes")}</h3><button className="quiet" onClick={() => {setChatOpen(false); setRoomSettings(false);}}>{t("Close", "Cerrar")}</button></div>}
          {!remote && <div className="section-title"><h3>{t("Messages", "Mensajes")}</h3><small role="status">{disconnected ? t("Offline", "Sin conexión") : recovering ? t("Reconnecting…", "Reconectando…") : online !== null
            ? t(`${online} online`, `${online} en línea`)
            : connected ? t("Messages synchronized", "Mensajes sincronizados") : privateRoom ? t("Reconnecting · checking for new messages", "Reconectando · buscando mensajes nuevos") : t("Syncing periodically", "Sincronización periódica")}</small></div>}
          {privateRoom && !remote && <div className="stack">
            {room.expires_at && <small>{t("Expires", "Vence")} · {new Date(room.expires_at).toLocaleString(roomLocale)}</small>}
            {!room.expires_at && <small>{t("Permanent conversation", "Conversación permanente")}</small>}
            <p role="status">{participants.length ? participants.join(", ") + (stale ? disconnected || peerGone ? t(" · Offline", " · Sin conexión") : t(" · Reconnecting", " · Reconectando") : "") : online === null
              ? t("Connecting presence…", "Conectando presencia…") : t("Waiting for the other person", "Esperando a la otra persona")}</p>
            <div className="actions">
              {playing && <button onClick={stopPlayback}>{t("Stop audio", "Detener audio")}</button>}
              <button className="quiet" aria-expanded={roomSettings} onClick={() => setRoomSettings(!roomSettings)}><Volume2 size={17} />{t("Audio and language", "Audio e idioma")}</button>
            </div>
          </div>}
          {!privateRoom&&<button aria-expanded={roomSettings} onClick={()=>setRoomSettings(!roomSettings)}>{t("Identity, language and audio","Identidad, idioma y audio")}</button>}
          {supportsChannels && roomSettings && <>
            <label>{t("Display name", "Nombre visible")}<input value={displayName} maxLength={40} onChange={(event) => {
              editName(event.target.value);
            }} /></label>
          </>}
          {!privateRoom&&roomSettings&&<button disabled={busy||!displayName.trim()} onClick={()=>void run(async()=>{
            const result=await db.from("puente_room_members").update({display_name:displayName.trim()}).eq("room_id",room.id).eq("user_id",userId).select("user_id").single();
            if(result.error)throw Error(t("Could not save name","No se pudo guardar el nombre"));
            setNotice(t("Name saved.","Nombre guardado."));
            await refreshRoom.current();
          })}>{t("Save name for this space","Guardar nombre en este espacio")}</button>}
          {roomSettings && <div className="stack">
          <label>{t("I speak", "Hablo")}<select disabled={voiceState !== "idle"} value={preferences.source} onChange={event => updatePreferences?.({source: event.target.value as Preferences["source"]})}>
            <option value="auto">{t("Detect automatically", "Detectar automáticamente")}</option>
            {Object.entries(languages).map(([code,label]) => <option key={code} value={code}>{languageNames.of(code) ?? label}</option>)}
          </select></label>
          <label>{t("Read messages in", "Leé mensajes en")}<select disabled={busy||voiceState!=="idle"} value={language} onChange={(event) => {
            lastRun.current++;
            translationCall.current?.abort();
            stopPlayback();
            setTranslationRunning(false);
            setAnswer("");
            setLanguage(event.target.value as Language);
            updatePreferences?.({language: event.target.value as Language});
            setTranslations({});
            setTranslationError(false);
            setSummary("");
            setSuggestions([]);
          }}>{Object.entries(languages).map(([code, label]) => <option key={code} value={code}>{languageNames.of(code) ?? label}</option>)}</select></label>
          <label className="check"><input type="checkbox" checked={autoVoice} onChange={(event) => {
            changeAudio(event.target.checked);
          }} />{t("Play new translated messages automatically · AI voice", "Reproducir mensajes nuevos traducidos · voz de IA")}</label>
          <label>{t("Playback voice", "Voz de reproducción")}<select value={preferredVoice.startsWith("openai:") || matchingVoices.some((entry) => entry.voiceURI === preferredVoice) ? preferredVoice : ""} onChange={(event) => {
            setPreferredVoice(event.target.value);
            if (event.target.value.startsWith("openai:")) updatePreferences?.({voice: event.target.value as Preferences["voice"]});
          }}>
            <option value="">{t("Automatic", "Automática")}</option>
            {supportedVoices.map((voice) => <option key={voice} value={`openai:${voice}`}>{voice}</option>)}
            {matchingVoices.map((entry) => <option value={entry.voiceURI} key={entry.voiceURI}>{entry.name}</option>)}
          </select></label>
          <details><summary>{t("Playback preferences", "Preferencias de reproducción")}</summary>
            <div className="stack">
              <label>{t("Speech speed", "Velocidad de voz")} · {playRate.toFixed(1)}×<input type="range" min=".7" max="1.4" step=".1" value={playRate} onChange={(event) => {
                const rate = +event.target.value;
                playPreferences.current.rate = rate;
                setPlayRate(rate);
                updatePreferences?.({rate});
              }} /></label>
              <label>{t("Voice volume", "Volumen de voz")} · {Math.round((privateRoom ? preferences.translatedVolume : playVolume) * 100)}%<input type="range" min="0" max="1" step=".05" value={privateRoom ? preferences.translatedVolume : playVolume} onChange={(event) => {
                const volume = +event.target.value;
                if (privateRoom) { updatePreferences?.({translatedVolume: volume}); return; }
                playPreferences.current.volume = volume;
                setPlayVolume(volume);
              }} /></label>
              <label className="check"><input type="checkbox" checked={showVoiceCaptions} onChange={event => { setShowVoiceCaptions(event.target.checked); updatePreferences?.({captions: event.target.checked}); }} />{t("Show voice-turn captions", "Mostrar subtítulos de los turnos de voz")}</label>
            </div>
          </details>
          </div>}
          {translationRunning && (!remote || chatOpen) && <p className="muted" role="status">{t("Translating messages…", "Traduciendo mensajes…")}</p>}
          {(!remote || chatOpen) && <div className="room-messages" ref={feedElement} onScroll={event => {
            const el = event.currentTarget;
            autoScroll.current = el.scrollHeight - el.clientHeight - el.scrollTop < 56;
          }}>
            {renderedMessages.length === 0 && <p className="muted">{remote && !chatOpen ? t("Voice turns appear here.", "Los turnos de voz aparecen acá.") : t("Start the conversation.", "Empezá la conversación.")}</p>}
            {renderedMessages.map((entry) => <div key={entry.id} className="message-bubble" data-mine={entry.sender_id === userId}>
              <small>{entry.sender_id === userId ? t("You", "Vos") : entry.speaker_name || (privateRoom ? t("Other participant", "Otra persona") : members.find(m=>m.user_id===entry.sender_id)?.display_name || entry.sender_id.slice(0,6))}{privateRoom && entry.channel === "voice" ? (remote ? t(" · Voice turn", " · Turno de voz") : t(" · Voice note", " · Nota de voz")) : ""} · {new Date(entry.created_at).toLocaleTimeString(roomLocale, { hour: "2-digit", minute: "2-digit" })}</small>
              {privateRoom && entry.sender_id === userId && <small>{receipts.has(entry.id)
                ? t("Delivered to the other device", "Entregado al otro dispositivo") : t("Saved", "Guardado")}</small>}
              {(entry.channel !== "voice" || showVoiceCaptions) && <p className={remote && entry.channel === "voice" ? "remote-translation" : undefined}
                lang={translations[entry.id] ? language : undefined}>{translations[entry.id] || (remote && entry.sender_id !== userId && !translationError
                  ? t("Translation pending…", "Traducción pendiente…") : entry.body)}</p>}
              {replay(entry)}
              {!privateRoom&&<button className="quiet" disabled={busy||voiceState!=="idle"} onClick={()=>{setSource(entry);setPanel("idea")}}>{t("Link an idea","Vincular una idea")}</button>}
              {(entry.channel !== "voice" || showVoiceCaptions) && (remote && entry.sender_id !== userId || translations[entry.id] && translations[entry.id] !== entry.body) && <details><summary>{t("Original", "Original")}</summary><p>{entry.body}</p></details>}
            </div>)}
          </div>}
          {!privateRoom && messages.length > 0 && <div><button disabled={busy} onClick={() => void run(async () => {
            const resolved = { ...translations };
            const missing = messages.filter((entry) => !resolved[entry.id]);
            for (let index = 0; index < missing.length; index += 8) {
              const ids = missing.slice(index, index + 8).map((entry) => entry.id);
              const result = await ai<{ translations: { id: string; text: string }[] }>("room_translate", { room: room.id, language, ids });
              for (const entry of result.translations) resolved[entry.id] = entry.text;
            }
            if (messages.some((entry) => !resolved[entry.id])) throw new Error(t("Some messages could not be translated.", "No se pudieron traducir todos los mensajes."));
            const started = new Date(messages[0].created_at).getTime();
            await onSave(room.id, language, messages.map((entry) => ({
              start_ms: Math.min(7_200_000, Math.max(0, new Date(entry.created_at).getTime() - started)),
              source: entry.body, translation: resolved[entry.id],
            })));
          })}>{t("Save recent chat and turns to personal Memory", "Guardar chat y turnos recientes en mi Memoria")}</button></div>}
          {translationError && <button onClick={() => { setTranslationError(false); setNotice(""); }}>{t("Retry translation", "Reintentar traducción")}</button>}
          {privateRoom && memoryReady && <details className="call-privacy"><summary>{t("Privacy", "Privacidad")} · {allowMemory ? t("Saving allowed", "Guardado permitido") : t("Saving off", "Guardado desactivado")}</summary><label className="check"><input type="checkbox" checked={allowMemory} disabled={voiceState !== "idle" || busy} onChange={(event) => setAllowMemory(event.target.checked)} />{t("Allow this conversation's participants to save my next messages in their Memory.", "Permitir que los participantes guarden mis próximos mensajes en su Memoria.")}</label></details>}
          {!remote && supportsChannels && (privateRoom || channel === "voice") && <div className="stack">
            <meter ref={meter} min={0} max={1} value={0} aria-label={t("Microphone level", "Nivel del micrófono")} />
            <label className="check"><input type="checkbox" checked={voiceConsent} disabled={voiceState !== "idle"} onChange={(event) => setVoiceConsent(event.target.checked)} />
              {t("Send audio to OpenAI for transcription. Only text is shared here.", "Enviar el audio a OpenAI para transcribirlo. En la sala solo se comparte el texto.")}</label>
            <div className="actions">
              {voiceState === "idle" && <button disabled={!voiceConsent || busy || offline || accessUncertain} onClick={() => void startVoice()}><Mic size={17} />{t("Record voice message", "Grabar mensaje de voz")}</button>}
              {voiceState === "opening" && <button onClick={cancelVoice}>{t("Cancel", "Cancelar")}</button>}
              {voiceState === "recording" && <button onClick={() => void stopVoice()}>{t("Stop and send", "Detener y enviar")}</button>}
              {voiceState === "recording" && <button onClick={() => {
                cancelVoice();
              }}>{t("Discard recording", "Descartar grabación")}</button>}
              <span role="status">{voiceState === "opening" ? t("Opening microphone…", "Abriendo micrófono…")
                : voiceState === "recording" ? t("Recording · up to 8 seconds", "Grabando · hasta 8 segundos")
                : voiceState === "processing" ? t("Transcribing…", "Transcribiendo…") : ""}</span>
            </div>
          </div>}
          {(privateRoom||channel==="general") && (!remote || chatOpen) && <form className="stack" onSubmit={(event) => {
            event.preventDefault();
            if (offline || accessUncertain || busy || !message.trim() || (privateRoom && voiceState !== "idle")) return;
            void run(async () => {
              await sendMessage(message.trim(), privateRoom ? "general" : channel);
              setMessage(current => current === message ? "" : current);
            });
          }}>
            <label>{t("Your message", "Tu mensaje")}<textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={1200} rows={2} required /></label>
            <div><button className="primary" disabled={offline || accessUncertain || busy || !message.trim() || (privateRoom && voiceState !== "idle")}><Send size={16} />{t("Send", "Enviar")}</button></div>
          </form>}
          {privateRoom && delivery !== "idle" && (!remote || chatOpen || delivery !== "stored") && <p role="status">{delivery === "sending" ? t("Sending…", "Enviando…")
            : delivery === "stored" ? t("Saved in this conversation", "Guardado en esta conversación") : t("Delivery unconfirmed", "Envío sin confirmar")}</p>}
          {privateRoom && roomSettings && <details><summary>{t("Audio diagnostics", "Diagnóstico de audio")}</summary>
            <p>{t("Waiting for translation", "Pendientes de traducción")} · {visibleMessages.filter(entry => entry.sender_id !== userId && !translations[entry.id]).length}</p>
            <p>{!offline && connected ? t("Live messages", "Mensajes en vivo") : t("Periodic sync", "Sincronización periódica")} · {playing ? t("Playing", "Reproduciendo") : !autoVoice ? t("Manual playback", "Reproducción manual") : t("Automatic playback", "Reproducción automática")}</p>
            <ul>{Object.entries(voiceMetrics).map(([stage, ms]) => <li key={stage}>{timingLabels[stage] ?? t("Audio", "Audio")} · {Math.round(ms)} ms</li>)}</ul></details>}
          {onPrivateSave && authorizedMessages.length > 0 && <details><summary>{t("Save authorized messages", "Guardar mensajes autorizados")}</summary>
            <div className="stack">
              <label className="check"><input type="checkbox" checked={memoryConsent} onChange={(event) => setMemoryConsent(event.target.checked)} />{t("Save the messages whose authors explicitly allowed it.", "Guardar los mensajes cuyos autores lo autorizaron expresamente.")}</label>
              {remote && memoryConsent && remoteSave !== "idle" && <small role="status">{remoteSave === "saved"
                ? t("Saved to your Memory", "Guardado en tu Memoria") : remoteSave === "final-only"
                  ? t("Progressive saving requires the staging migration.", "El guardado progresivo requiere la migración de staging.")
                  : t("Save pending", "Guardado pendiente")}</small>}
              <button disabled={!memoryConsent || busy || voiceState !== "idle"} onClick={() => void run(async () => {
                const items = [];
                for (let i = 0; i < authorizedMessages.length; i += 8) {
                  const ids = authorizedMessages.slice(i, i + 8).map((entry) => entry.id);
                  const result = await ai<{ translations: { id: string; text: string }[] }>("room_translate", { room: room.id, language, ids });
                  items.push(...result.translations.map(({ id, text }) => ({ id, translation: text })));
                }
                if (items.length !== authorizedMessages.length) throw new Error(t("Some authorized messages could not be translated.", "No se pudieron traducir algunos mensajes autorizados."));
                const snapshot = remoteSnapshot.current;
                if (remote && remoteSave === "saved" && snapshot?.language === language) {
                  const all = new Map([...snapshot.messages, ...items.map(({ id, translation }) => [id, translation] as const)]);
                  await onPrivateSave(room.id, language, [...all].slice(0, 100).map(([id, translation]) => ({ id, translation })), snapshot.id);
                } else await onPrivateSave(room.id, language, items);
              })}>{t("Save to Memory", "Guardar en Memoria")}</button>
            </div>
          </details>}
        </section>}
        {!privateRoom&&(panel==="idea"||panel==="task")&&(boardReady?
          <ProjectBoard paused={offline || accessUncertain} key={room.id+panel+language} {...{db,ai,t,language,tasks,busy,run,source}}
            members={members.map(member=>({...member,display_name:member.display_name||livePeers[member.user_id]?.name||null}))} user={userId} room={room.id}
            ideas={panel==="idea"} clear={()=>setSource(undefined)} refresh={()=>refreshRoom.current()}/>:
          <button onClick={()=>void refreshRoom.current()}>{t("Reload board","Recargar tablero")}</button>)}
        {!privateRoom&&<details className="surface stack"><summary>{t("Team assistant · AI","Asistente del equipo · IA")}</summary>
          <p>{t("Recent messages, ideas, tasks and published summaries. AI proposals need confirmation.","Mensajes recientes, ideas, tareas y resúmenes publicados. Las propuestas de IA requieren confirmación.")}</p>
          <button disabled={offline || accessUncertain || busy || !messages.length} onClick={() => void run(async () => {
            const result = await ai<{ summary: string; suggestions?: string[] }>("room_summary", { room: room.id, language });
            setSummary(result.summary);
            setSuggestions(result.suggestions ?? []);
          })}>{t("Summarize recent work", "Resumir trabajo reciente")}</button>
          {summary && <p className="whitespace-pre-wrap" role="status">{summary}</p>}
          {suggestions.length > 0 && <div className="stack">
            <h4>{t("AI task proposals", "Tareas propuestas por IA")}</h4>
            {suggestions.map((suggestion, index) => <div key={index} className="stack">
              <p>{suggestion}</p>
              <div><button disabled={offline || accessUncertain || busy} onClick={() => void run(async () => {
                const { error } = await db.from("puente_room_tasks").insert({ room_id: room.id, body: suggestion });
                if (error) throw new Error(t("Could not add task.","No se pudo agregar la tarea."));
                setSuggestions((current) => current.filter((item) => item !== suggestion));
                await refreshRoom.current();
              })}><Plus size={16} />{t("Add to tasks", "Agregar a tareas")}</button></div>
            </div>)}
          </div>}
        <form className="surface stack" onSubmit={(event) => {
          event.preventDefault();
          if (offline || accessUncertain || busy || !question.trim()) return;
          setAnswer("");
          void run(async () => {
            const result = await ai<{ answer: string }>("room_ask", { room: room.id, language, question });
            setAnswer(result.answer);
          });
        }}>
          <h3>{t("Space assistant", "Asistente del espacio")}</h3>
          <label>{t("Question about this space", "Pregunta sobre este espacio")}<input required maxLength={1000} value={question} onChange={(event) => setQuestion(event.target.value)} /></label>
          <div><button disabled={offline || accessUncertain || busy || !question.trim()}>{t("Ask", "Preguntar")}</button></div>
          {answer && <p role="status" className="whitespace-pre-wrap">{answer}</p>}
        </form>
        </details>}
        {!privateRoom&&!offline&&!accessUncertain&&<TeamMemory key={room.id} db={db} room={room} userId={userId} recap={summary} t={t} />}
      </div>

    </div>
    </>}
    {notice && !(remote && !room && entryMode) && <p role="status" className="notice">{notice}</p>}
  </div>;
}
