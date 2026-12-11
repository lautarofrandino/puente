"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowUpRight, Copy, Plus, Send, Users } from "lucide-react";
import { enqueueVoice, stopPlayback, unlockPlayback } from "../lib/playback";
import { audioSegment, CommunicationError } from "../lib/communication-client";
import { recordSegments } from "../lib/segment-capture";
import { languages, type Language } from "../lib/languages";

type Room = { id: string; name: string; owner_id: string };
type RoomChannel = "general" | "voice";
type Message = { id: string; sender_id: string; body: string; created_at: string; channel?: RoomChannel; speaker_name?: string };
type Task = { id: string; body: string; done: boolean; kind?: "task" | "idea"; is_decision?: boolean };
type Translate = (en: string, es: string) => string;
type Ask = <T>(operation: string, payload: object, signal?: AbortSignal) => Promise<T>;

export function BuildRoom({ db, userId, ai, t, defaultLanguage, onSave, privateRoom = false }: {
  db: SupabaseClient; userId: string; ai: Ask; t: Translate; privateRoom?: boolean;
  defaultLanguage: Language;
  onSave: (roomId: string, language: Language, segments: { start_ms: number; source: string; translation: string }[]) => Promise<void>;
}) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [room, setRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [channel, setRoomChannel] = useState<RoomChannel>("general");
  const [supportsChannels, setSupportsChannels] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [preferredVoice, setPreferredVoice] = useState("");
  const [online, setOnline] = useState<number | null>(null);
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [voiceState, setVoiceState] = useState<"idle" | "opening" | "recording" | "processing">("idle");
  const voiceAbort = useRef<AbortController | null>(null);
  const voiceStop = useRef<(() => Promise<void>) | null>(null);
  const voiceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [name, setName] = useState("");
  const [invite, setInvite] = useState("");
  const [issuedInvite, setIssuedInvite] = useState("");
  const [message, setMessage] = useState("");
  const [task, setTask] = useState("");
  const [idea, setIdea] = useState("");
  const [ideaSupport, setIdeaSupport] = useState(false);
  const [decisionSupport, setDecisionSupport] = useState(false);
  const [asDecision, setAsDecision] = useState(false);
  const [autoVoice, setAutoVoice] = useState(false);
  const [translationRunning, setTranslationRunning] = useState(false);
  const voiceEnabled = useRef(false);
  const voiceBusy = useRef(false);
  const knownMessages = useRef<Set<string> | null>(null);
  const speakable = useRef(new Set<string>());
  const translationCall = useRef<AbortController | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [language, setLanguage] = useState<Language>(defaultLanguage);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translationError, setTranslationError] = useState(false);
  const [notice, setNotice] = useState("");
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const inviteParam = privateRoom ? "connect" : "room";
  const kind = privateRoom ? "connection" : "team";
  const refreshRoom = useRef<() => Promise<void>>(async () => {});
  const translate = useRef(ai);
  const translateLabel = useRef(t);
  const lastRun = useRef(0);

  useEffect(() => { translate.current = ai; translateLabel.current = t; }, [ai, t]);
  useEffect(() => {
    const auto = localStorage.getItem("puente-room-auto-voice") === "on";
    voiceEnabled.current = auto;
    setAutoVoice(auto);
    setDisplayName(localStorage.getItem("puente-display-name") ?? "");
    setPreferredVoice(localStorage.getItem("puente-voice-uri") ?? "");
    setInvite(new URLSearchParams(location.search).get(inviteParam) ?? "");
    let mounted = true;
    async function listRooms() {
      let result = await db.from("puente_rooms").select("id,name,owner_id").eq("kind", kind).order("created_at", { ascending: false });
      if (!privateRoom && result.error?.code === "42703") {
        result = await db.from("puente_rooms").select("id,name,owner_id").order("created_at", { ascending: false });
      }
      if (!mounted) return;
      if (result.error) setNotice(translateLabel.current("Could not load rooms. Check the Supabase migration.", "No se pudieron cargar las salas. Revisá la migración en Supabase."));
      else setRooms(result.data ?? []);
    }
    void listRooms();
    return () => { mounted = false; };
  }, [db, inviteParam, kind, privateRoom]);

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

  useEffect(() => {
    if (!room || !supportsChannels) return;
    let mounted = true;
    const presence = db.channel(`puente-presence:${room.id}`, { config: { private: true, presence: { key: userId } } })
      .on("presence", { event: "sync" }, () => {
        if (mounted) setOnline(Object.keys(presence.presenceState()).length);
      }).subscribe((status) => {
        if (!mounted) return;
        if (status === "SUBSCRIBED") void presence.track({ connected: true });
        else setOnline(null);
      });
    return () => { mounted = false; void db.removeChannel(presence); };
  }, [db, room, supportsChannels, userId]);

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
          if (row.sender_id !== userId) speakable.current.add(row.id);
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
        .eq("room_id", room!.id).order("created_at").limit(100);
      const feedQuery = (columns: string) => db.from("puente_room_messages").select(columns)
        .eq("room_id", room!.id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
      const [firstFeed, firstBoard] = await Promise.all([
        feedQuery("id,sender_id,body,created_at,channel,speaker_name"),
        boardQuery("id,body,done,kind,is_decision"),
      ]);
      const feed = firstFeed.error?.code === "42703" ? await feedQuery("id,sender_id,body,created_at") : firstFeed;
      const secondBoard = firstBoard.error?.code === "42703" ? await boardQuery("id,body,done,kind") : firstBoard;
      const hasIdeas = !secondBoard.error;
      const board = secondBoard.error?.code === "42703" ? await boardQuery("id,body,done") : secondBoard;
      if (!mounted || current !== request) return;
      if (feed.error || board.error) setNotice(translateLabel.current("Could not load room activity.", "No se pudo cargar la actividad de la sala."));
      if (feed.data) {
        const rows = (feed.data as unknown as Message[]).reverse();
        acceptMessages(rows);
        setMessages((current) => {
          const combined = new Map(current.map((row) => [row.id, row]));
          for (const row of rows) combined.set(row.id, row);
          return [...combined.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).slice(-50);
        });
        ready = true;
        setSupportsChannels(!firstFeed.error);
      }
      if (board.data) {
        setTasks(board.data as unknown as Task[]);
        setIdeaSupport(hasIdeas);
        setDecisionSupport(!firstBoard.error);
      }
    }
    refreshRoom.current = refresh;
    const filter = `room_id=eq.${room.id}`;
    const channel = db.channel(`puente-build-${room.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "puente_room_messages", filter }, (event) => {
        if (!mounted || !ready) { schedule(); return; }
        const row = event.new as Message;
        acceptMessages([row]);
        setMessages((current) => current.some((item) => item.id === row.id) ? current
          : [...current, row].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).slice(-50));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "puente_room_tasks", filter }, schedule)
      .subscribe((status) => {
        if (!mounted) return;
        live = status === "SUBSCRIBED";
        setConnected(live);
        if (live && ready) schedule();
      });
    void refresh();
    const poll = setInterval(() => { if (!live) void refresh(); }, 12_000);
    return () => {
      mounted = false;
      refreshRoom.current = async () => {};
      clearInterval(poll);
      if (scheduled) clearTimeout(scheduled);
      void db.removeChannel(channel);
    };
  }, [db, room, userId]);

  const visibleMessages = messages.filter((entry) => (entry.channel ?? "general") === channel);
  const matchingVoices = voices.filter((entry) => entry.lang.toLowerCase().split("-")[0] === language);
  const pendingIds = visibleMessages.filter((entry) => entry.sender_id !== userId && !(entry.id in translations))
    .slice(-8).map((entry) => entry.id).join(",");
  const playbackChoice = useRef(preferredVoice);
  useEffect(() => { playbackChoice.current = preferredVoice; }, [preferredVoice]);

  useEffect(() => {
    if (!room || !pendingIds || translationError || translationRunning) return;
    const run = lastRun.current;
    const ids = pendingIds.split(",");
    const controller = new AbortController();
    translationCall.current = controller;
    setTranslationRunning(true);
    void translate.current<{ translations: { id: string; text: string }[] }>("room_translate",
      { room: room.id, language, ids }, controller.signal).then(({ translations }) => {
        if (run !== lastRun.current || controller.signal.aborted) return;
        const byId = Object.fromEntries(translations.map(({ id, text }) => [id, text]));
        setTranslations((current) => ({ ...current, ...Object.fromEntries(ids.map((id) => [id, byId[id] ?? ""])) }));
        for (const id of ids) {
          if (!speakable.current.delete(id) || !voiceEnabled.current || voiceBusy.current || !byId[id]) continue;
          enqueueVoice({
            text: byId[id], language, voice: playbackChoice.current,
            token: async () => (await db.auth.getSession()).data.session?.access_token,
            onError: () => setNotice(translateLabel.current("Could not play the translated voice.", "No se pudo reproducir la voz traducida.")),
          });
        }
      }).catch(() => {
        if (run === lastRun.current && !controller.signal.aborted) setTranslationError(true);
      }).finally(() => {
        if (translationCall.current === controller) {
          translationCall.current = null;
          if (!controller.signal.aborted) setTranslationRunning(false);
        }
      });
  }, [db, room, language, pendingIds, translationError, translationRunning]);

  function enter(next: Room | null) {
    lastRun.current++;
    translationCall.current?.abort();
    setTranslationRunning(false);
    knownMessages.current = null;
    speakable.current.clear();
    setRoom(next);
    setIssuedInvite("");
    setMessages([]);
    setRoomChannel("general");
    setSupportsChannels(false);
    setOnline(null);
    setVoiceConsent(false);
    setAsDecision(false);
    setTasks([]);
    setTranslations({});
    setTranslationError(false);
    setNotice("");
    setSummary("");
    setSuggestions([]);
    setConnected(false);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    try { await action(); }
    catch (error) { setNotice(error instanceof Error ? error.message : t("Please try again.", "Volvé a intentar.")); }
    finally { setBusy(false); }
  }

  async function sendMessage(body: string, destination: RoomChannel) {
    if (!room) return;
    const payload: { room_id: string; body: string; channel?: RoomChannel; speaker_name?: string | null } = supportsChannels
      ? { room_id: room.id, body, channel: destination, speaker_name: displayName.trim() || null }
      : { room_id: room.id, body };
    const { error } = await db.from("puente_room_messages").insert(payload);
    if (error) throw new Error(t("Could not send your message.", "No se pudo enviar el mensaje."));
    await refreshRoom.current();
  }

  async function stopVoice() {
    const end = voiceStop.current;
    if (!end) return;
    voiceStop.current = null;
    if (voiceTimer.current) clearTimeout(voiceTimer.current);
    setVoiceState("processing");
    try { await end(); } finally {
      voiceAbort.current?.abort();
      setVoiceState("idle");
      voiceBusy.current = false;
      setVoiceConsent(false);
    }
  }

  async function startVoice() {
    if (!voiceConsent || !supportsChannels || voiceState !== "idle") return;
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      setNotice(t("Microphone is unavailable in this browser.", "El micrófono no está disponible en este navegador."));
      return;
    }
    stopPlayback();
    voiceBusy.current = true;
    const controller = new AbortController();
    voiceAbort.current = controller;
    setVoiceState("opening");
    setNotice("");
    try {
      const capture = await recordSegments(async (audio) => {
        let source: string;
        try {
          ({ source } = await audioSegment(audio, language,
            async () => (await db.auth.getSession()).data.session?.access_token, controller.signal, "transcribe"));
        } catch (error) {
          if (controller.signal.aborted) throw error;
          throw new Error(error instanceof CommunicationError && error.status === 429
            ? t("Audio translation limit reached.", "Alcanzaste el límite de traducción de audio.")
            : t("Could not transcribe your message.", "No se pudo transcribir tu mensaje."));
        }
        if (typeof source !== "string" || !source.trim()) throw new Error(t("No speech was detected.", "No se detectó voz."));
        if (!controller.signal.aborted) await sendMessage(source.trim().slice(0, 1200), "voice");
      }, (error) => {
        if (!controller.signal.aborted) {
          setNotice(error instanceof Error ? error.message : t("Could not process audio.", "No se pudo procesar el audio."));
          void stopVoice();
        }
      }, controller.signal);
      voiceStop.current = capture.stop;
      voiceTimer.current = setTimeout(() => void stopVoice(), 8000);
      setVoiceState("recording");
    } catch (error) {
      if (!controller.signal.aborted) setNotice(error instanceof DOMException && error.name === "NotAllowedError"
        ? t("Microphone permission was denied.", "No se concedió permiso de micrófono.")
        : t("Could not open the microphone.", "No se pudo abrir el micrófono."));
      controller.abort();
      voiceBusy.current = false;
      setVoiceState("idle");
    }
  }

  async function open(create: boolean) {
    await run(async () => {
      const code = invite.trim();
      if (!create && !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(code)) {
        throw new Error(t("Enter a valid room code.", "Ingresá un código válido."));
      }
      const result = create
        ? await db.rpc(privateRoom ? "puente_create_connection" : "puente_create_room", { p_name: name })
        : await db.rpc("connection_join_room", { p_code: code, p_kind: kind });
      if (result.error) throw new Error(result.error.message.includes("two participants")
        ? t("This conversation already has two participants.", "Esta conversación ya tiene dos participantes.")
        : t("Could not open this room. Check the invite code or the Supabase migration.", "No se pudo abrir la sala. Revisá el código o la migración de Supabase."));
      const query = () => db.from("puente_rooms").select("id,name,owner_id").eq("id", result.data);
      let roomResult = await query().eq("kind", kind).single();
      if (!privateRoom && roomResult.error?.code === "42703") roomResult = await query().single();
      if (roomResult.error) throw new Error(t("This invite belongs to a different room type.", "Esta invitación pertenece a otro tipo de sala."));
      const data = roomResult.data;
      setRooms((current) => [data, ...current.filter((entry) => entry.id !== data.id)]);
      setName("");
      enter(data);
    });
  }

  const heading = privateRoom ? t("Private conversation", "Conversación privada") : t("Build together", "Construí en equipo");
  return <div className="stack">
    {!room ? <>
      <div className="section-title"><Users size={22} /><h2>{heading}</h2></div>
      <div className="team-grid">
        <form className="surface stack" onSubmit={(event) => { event.preventDefault(); void open(true); }}>
          <h3>{privateRoom ? t("Start a conversation", "Iniciá una conversación") : t("Create a room", "Creá una sala")}</h3>
          <label>{t("Room name", "Nombre de la sala")}<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} /></label>
          <div><button className="primary" disabled={busy || !name.trim()}><Plus size={16} />{t("Create room", "Crear sala")}</button></div>
        </form>
        <form className="surface stack" onSubmit={(event) => { event.preventDefault(); void open(false); }}>
          <h3>{t("Join a room", "Unite a una sala")}</h3>
          <label>{t("Room code", "Código de sala")}<input value={invite} onChange={(event) => setInvite(event.target.value)} required maxLength={36} /></label>
          <div><button disabled={busy || !invite.trim()}><ArrowUpRight size={16} />{t("Join room", "Unirme")}</button></div>
        </form>
      </div>
      {rooms.length > 0 && <div className="surface stack"><h3>{t("Your rooms", "Tus salas")}</h3>
        {rooms.map((entry) => <button key={entry.id} disabled={busy} onClick={() => enter(entry)}>{entry.name} <ArrowUpRight size={16} /></button>)}
      </div>}
    </> : <>
      <div className="section-title team-heading">
        <div><button disabled={busy || voiceState !== "idle"} onClick={() => enter(null)}>{t("All rooms", "Todas las salas")}</button><h2>{room.name}</h2></div>
        {room.owner_id === userId ? <div className="actions">
          <button disabled={busy} onClick={() => void run(async () => {
            const { data, error } = await db.rpc("connection_issue_invite", { p_room: room.id });
            if (error || typeof data !== "string") throw new Error(t("Could not create an expiring invitation. Check the migration.", "No se pudo crear la invitación con vencimiento. Revisá la migración."));
            setIssuedInvite(data);
            setNotice(t("Invite created. It expires in 24 hours.", "Invitación creada. Vence en 24 horas."));
          })}>{t("New invite", "Nueva invitación")}</button>
          {issuedInvite && <button disabled={busy} onClick={() => void run(async () => {
            const link = new URL(location.pathname, location.origin);
            link.searchParams.set(inviteParam, issuedInvite);
            await navigator.clipboard.writeText(link.toString());
            setNotice(t("Invite link copied.", "Enlace de invitación copiado."));
          })}><Copy size={16} />{t("Copy invite", "Copiar invitación")}</button>}
          <button disabled={busy} onClick={() => void run(async () => {
            const { error } = await db.rpc("connection_revoke_invites", { p_room: room.id });
            if (error) throw error;
            setIssuedInvite("");
            setNotice(t("Invites revoked.", "Invitaciones revocadas."));
          })}>{t("Revoke invites", "Revocar invitaciones")}</button>
        </div> : <button disabled={busy || voiceState !== "idle"} onClick={() => void run(async () => {
          if (!window.confirm(t("Leave this room?", "¿Salir de esta sala?"))) return;
          const { error } = await db.rpc("connection_leave_room", { p_room: room.id });
          if (error) throw error;
          setRooms((current) => current.filter((entry) => entry.id !== room.id));
          enter(null);
        })}>{t("Leave room", "Salir de la sala")}</button>}
      </div>
      <div className={privateRoom ? "team-grid team-grid--private" : "team-grid"}>
        <section className="surface stack">
          <div className="section-title"><h3>{t("Messages", "Mensajes")}</h3><small role="status">{online !== null
            ? t(`${online} online`, `${online} en línea`)
            : connected ? t("Messages synchronized", "Mensajes sincronizados") : t("Syncing periodically", "Sincronización periódica")}</small></div>
          {supportsChannels && <>
            <div className="actions" aria-label={t("Room channels", "Canales de la sala")}>
              <button aria-pressed={channel === "general"} disabled={voiceState !== "idle"} onClick={() => setRoomChannel("general")}># {t("General", "General")}</button>
              <button aria-pressed={channel === "voice"} onClick={() => setRoomChannel("voice")}># {t("Voice messages", "Mensajes de voz")}</button>
            </div>
            <label>{t("Display name", "Nombre visible")}<input value={displayName} maxLength={40} onChange={(event) => {
              setDisplayName(event.target.value);
              localStorage.setItem("puente-display-name", event.target.value);
            }} /></label>
          </>}
          <label>{t("Read messages in", "Leé mensajes en")}<select value={language} onChange={(event) => {
            lastRun.current++;
            translationCall.current?.abort();
            stopPlayback();
            setTranslationRunning(false);
            setLanguage(event.target.value as Language);
            setTranslations({});
            setTranslationError(false);
            setSummary("");
            setSuggestions([]);
          }}>{Object.entries(languages).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
          <label className="check"><input type="checkbox" checked={autoVoice} onChange={(event) => {
            const enabled = event.target.checked;
            voiceEnabled.current = enabled;
            setAutoVoice(enabled);
            localStorage.setItem("puente-room-auto-voice", enabled ? "on" : "off");
            if (enabled) void unlockPlayback().catch(() => {});
            else stopPlayback();
          }} />{t("Play new translated messages automatically · AI voice", "Reproducir mensajes nuevos traducidos · voz de IA")}</label>
          {translationRunning && <p className="muted" role="status">{t("Translating messages…", "Traduciendo mensajes…")}</p>}
          <label>{t("Playback voice", "Voz de reproducción")}<select value={preferredVoice.startsWith("openai:") || matchingVoices.some((entry) => entry.voiceURI === preferredVoice) ? preferredVoice : ""} onChange={(event) => {
            setPreferredVoice(event.target.value);
            localStorage.setItem("puente-voice-uri", event.target.value);
          }}>
            <option value="">{t("Automatic", "Automática")}</option>
            {["coral", "alloy", "marin", "cedar"].map((voice) => <option key={voice} value={`openai:${voice}`}>{voice}</option>)}
            {matchingVoices.map((entry) => <option value={entry.voiceURI} key={entry.voiceURI}>{entry.name}</option>)}
          </select></label>
          <div className="room-messages">
            {visibleMessages.length === 0 && <p className="muted">{t("Start the conversation.", "Empezá la conversación.")}</p>}
            {visibleMessages.map((entry) => <div key={entry.id} className="message-bubble">
              <small>{entry.sender_id === userId ? t("You", "Vos") : entry.speaker_name || t("Teammate", "Integrante")} · {new Date(entry.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
              <p>{translations[entry.id] || entry.body}</p>
              {translations[entry.id] && <button className="quiet" aria-label={t("Play translated message", "Escuchar mensaje traducido")} onClick={() => {
                stopPlayback();
                void unlockPlayback().catch(() => {});
                enqueueVoice({ text: translations[entry.id], language, voice: preferredVoice,
                  token: async () => (await db.auth.getSession()).data.session?.access_token,
                  onError: () => setNotice(t("Could not play the translation.", "No se pudo reproducir la traducción.")),
                });
              }}>
                {t("Play", "Escuchar")}
              </button>}
              {translations[entry.id] && translations[entry.id] !== entry.body && <details><summary>{t("Original", "Original")}</summary><p>{entry.body}</p></details>}
            </div>)}
          </div>
          {messages.length > 0 && <div><button disabled={busy} onClick={() => void run(async () => {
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
          })}>{t("Save recent messages to Memory", "Guardar mensajes recientes en Memoria")}</button></div>}
          {translationError && <button onClick={() => setTranslationError(false)}>{t("Retry translation", "Reintentar traducción")}</button>}
          {supportsChannels && channel === "voice" && <div className="stack">
            <label className="check"><input type="checkbox" checked={voiceConsent} disabled={voiceState !== "idle"} onChange={(event) => setVoiceConsent(event.target.checked)} />
              {t("Send my recording to OpenAI for transcription and share the text in this room.", "Enviar mi grabación a OpenAI para transcribirla y compartir el texto en esta sala.")}</label>
            <div className="actions">
              {voiceState === "idle" && <button disabled={!voiceConsent || busy} onClick={() => void startVoice()}>{t("Record voice message", "Grabar mensaje de voz")}</button>}
              {voiceState === "opening" && <button onClick={() => voiceAbort.current?.abort()}>{t("Cancel", "Cancelar")}</button>}
              {voiceState === "recording" && <button onClick={() => void stopVoice()}>{t("Stop and send", "Detener y enviar")}</button>}
              <span role="status">{voiceState === "opening" ? t("Opening microphone…", "Abriendo micrófono…")
                : voiceState === "recording" ? t("Recording · up to 8 seconds", "Grabando · hasta 8 segundos")
                : voiceState === "processing" ? t("Transcribing…", "Transcribiendo…") : ""}</span>
            </div>
          </div>}
          <form className="stack" onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await sendMessage(message.trim(), channel);
              setMessage("");
            });
          }}>
            <label>{t("Your message", "Tu mensaje")}<textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={1200} rows={2} required /></label>
            <div><button className="primary" disabled={busy || !message.trim()}><Send size={16} />{t("Send", "Enviar")}</button></div>
          </form>
        </section>
        {!privateRoom && <section className="surface stack">
          <h3>{t("Shared tasks", "Tareas compartidas")}</h3>
          {tasks.filter((entry) => entry.kind !== "idea").map((entry) => <label key={entry.id} className="check"><input type="checkbox" checked={entry.done} disabled={busy} onChange={(event) => {
            const done = event.target.checked;
            void run(async () => {
              const { error } = await db.from("puente_room_tasks").update({ done }).eq("id", entry.id).eq("room_id", room.id);
              if (error) throw new Error(error.message);
              setTasks((current) => current.map((item) => item.id === entry.id ? { ...item, done } : item));
              await refreshRoom.current();
            });
          }} />{entry.body}</label>)}
          <form className="stack" onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const { error } = await db.from("puente_room_tasks").insert({ room_id: room.id, body: task.trim() });
              if (error) throw new Error(error.message);
              setTask("");
              await refreshRoom.current();
            });
          }}>
            <label>{t("New task", "Nueva tarea")}<input required maxLength={240} value={task} onChange={(event) => setTask(event.target.value)} /></label>
            <div><button disabled={busy || !task.trim()}><Plus size={16} />{t("Add task", "Agregar tarea")}</button></div>
          </form>
          {ideaSupport && <>
            <hr />
            <h3>{t("Shared ideas and decisions", "Ideas y decisiones compartidas")}</h3>
            {tasks.filter((entry) => entry.kind === "idea").map((entry) => <p key={entry.id}>{entry.is_decision && <strong>{t("Decision", "Decisión")} · </strong>}{entry.body}</p>)}
            <form className="stack" onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const { error } = await db.from("puente_room_tasks").insert({
                  room_id: room.id, body: idea.trim(), kind: "idea", ...(decisionSupport && { is_decision: asDecision }),
                });
                if (error) throw new Error(error.message);
                setIdea("");
                await refreshRoom.current();
              });
            }}>
              <label>{asDecision ? t("New decision", "Nueva decisión") : t("New idea", "Nueva idea")}<input required maxLength={240} value={idea} onChange={(event) => setIdea(event.target.value)} /></label>
              {decisionSupport && <label className="check"><input type="checkbox" checked={asDecision} onChange={(event) => setAsDecision(event.target.checked)} />{t("Record as a decision", "Registrar como decisión")}</label>}
              <div><button disabled={busy || !idea.trim()}><Plus size={16} />{asDecision ? t("Share decision", "Compartir decisión") : t("Share idea", "Compartir idea")}</button></div>
            </form>
          </>}
          <hr />
          <button disabled={busy || !messages.length} onClick={() => void run(async () => {
            const result = await ai<{ summary: string; suggestions?: string[] }>("room_summary", { room: room.id, language });
            setSummary(result.summary);
            setSuggestions(result.suggestions ?? []);
          })}>{t("Summarize recent work", "Resumir trabajo reciente")}</button>
          {summary && <p className="whitespace-pre-wrap" role="status">{summary}</p>}
          {suggestions.length > 0 && <div className="stack">
            <h4>{t("Suggested tasks", "Tareas sugeridas")}</h4>
            {suggestions.map((suggestion, index) => <div key={index} className="stack">
              <p>{suggestion}</p>
              <div><button disabled={busy} onClick={() => void run(async () => {
                const { error } = await db.from("puente_room_tasks").insert({ room_id: room.id, body: suggestion });
                if (error) throw new Error(error.message);
                setSuggestions((current) => current.filter((item) => item !== suggestion));
                await refreshRoom.current();
              })}><Plus size={16} />{t("Add to tasks", "Agregar a tareas")}</button></div>
            </div>)}
          </div>}
        </section>}
      </div>
      <p className="muted">{room.owner_id === userId ? t("Owner", "Propietario") : t("Member", "Integrante")}</p>
      {issuedInvite && <p className="room-code">{t("Invite code", "Código de invitación")} <code>{issuedInvite}</code></p>}
    </>}
    {notice && <p role="status" className="notice">{notice}</p>}
  </div>;
}
