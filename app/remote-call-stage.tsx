"use client";

import { useEffect, useState } from "react";
import { AudioLines, Captions, MessageCircle, Mic, MicOff, PhoneOff, Settings2, Volume2, VolumeX } from "lucide-react";
import { languages } from "../lib/languages";
import type { RoomPeer } from "../lib/remote-room";

export default function RemoteCallStage({ self, peer, connected, presenceReady, voiceState, autoplay, captions, chat, settings,
  microphone, toggleAutoplay, toggleCaptions, toggleChat, toggleSettings, end, t }: {
  self: RoomPeer; peer?: RoomPeer; connected: boolean; presenceReady: boolean;
  voiceState: "idle" | "opening" | "recording" | "processing";
  autoplay: boolean; captions: boolean; chat: boolean; settings: boolean;
  microphone: () => void; toggleAutoplay: () => void; toggleCaptions: () => void;
  toggleChat: () => void; toggleSettings: () => void; end: () => void;
  t: (en: string, es: string) => string;
}) {
  const names = new Intl.DisplayNames([t("en", "es")], { type: "language" });
  const [joinedAt] = useState(() => Date.now());
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - joinedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [joinedAt]);
  const micLabel = voiceState === "recording" ? t("Translate and send", "Traducir y enviar")
    : voiceState === "opening" ? t("Cancel microphone", "Cancelar micrófono")
    : voiceState === "processing" ? t("Transcribing", "Transcribiendo") : t("Speak", "Hablar");

  return <section className="remote-call stack" aria-label={t("Voice conversation", "Conversación de voz")}>
    <div className="remote-call-status">
      <span className="connect-status" role="status">{!connected || !presenceReady
        ? t("Reconnecting…", "Reconectando…")
        : peer ? t("Connected", "Conectados") : t("Waiting for the other person", "Esperando a la otra persona")}</span>
      <time aria-label={t("Time in conversation", "Tiempo en conversación")}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</time>
    </div>
    <div className="remote-participants">
      {[self, peer].map((participant, index) => <div className="stack remote-participant" key={index} data-speaking={participant?.speaking === true}>
        <div className="remote-orb" aria-hidden="true"><AudioLines size={28} /></div>
        <strong>{participant?.name || (index === 0 ? t("You", "Vos") : peer ? t("Other participant", "Otra persona") : t("Waiting…", "En espera…"))}</strong>
        <small>{participant?.language ? t("Receives in ", "Recibe en ") + (names.of(participant.language) ?? languages[participant.language]) : (index === 1 ? t("Not connected", "Sin conectar") : "")}</small>
        {participant && <small>{participant.source && <>{t("Speaks", "Habla")} {names.of(participant.source)} · </>}{participant.muted ? t("Mic off", "Micrófono apagado") : participant.speaking ? t("Speaking", "Hablando") : participant.muted === false ? t("Mic on", "Micrófono activo") : ""}</small>}
      </div>)}
    </div>
    <small className="remote-mode">{autoplay ? t("Voice turns · translated audio", "Turnos de voz · audio traducido") : t("Voice turns · tap Play to listen", "Turnos de voz · tocá Escuchar para oír la traducción")}</small>
    <div className="connect-interaction-bar" role="group" aria-label={t("Call controls", "Controles de conversación")}>
      <button className="quiet" type="button" title={micLabel} disabled={voiceState === "processing"} onClick={microphone}>
        {voiceState === "recording" ? <Mic size={18} /> : <MicOff size={18} />}{micLabel}
      </button>
      <button className="quiet" type="button" aria-pressed={autoplay} onClick={toggleAutoplay} title={t("Play received translations automatically", "Reproducir traducciones recibidas automáticamente")}>
        {autoplay ? <Volume2 size={17} /> : <VolumeX size={17} />}{autoplay ? t("Audio on", "Audio activo") : t("Manual audio", "Audio manual")}
      </button>
      <button className="quiet" type="button" aria-pressed={captions} onClick={toggleCaptions}><Captions size={18} />{t("Captions", "Subtítulos")}</button>
      <button className="quiet" type="button" aria-expanded={chat} onClick={toggleChat}><MessageCircle size={17} />{t("Chat", "Chat")}</button>
      <button className="quiet" type="button" aria-expanded={settings} onClick={toggleSettings}><Settings2 size={17} />{t("Settings", "Ajustes")}</button>
      <button className="quiet" type="button" onClick={end}><PhoneOff size={17} />{t("End", "Finalizar")}</button>
    </div>
  </section>;
}
