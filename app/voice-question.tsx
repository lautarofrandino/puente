"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { audioSegment, type TokenProvider } from "../lib/communication-client";
import type { Language } from "../lib/languages";
import { outputContext, unlockPlayback } from "../lib/playback";
import { recordSegments } from "../lib/segment-capture";

export default function VoiceQuestion({ language, token, onText, t }: {
  language: Language; token: TokenProvider; onText: (text: string) => void; t: (en: string, es: string) => string;
}) {
  const [state, setState] = useState<"idle" | "opening" | "recording" | "processing">("idle");
  const [error, setError] = useState("");
  const job = useRef<AbortController | null>(null);
  const end = useRef<(() => Promise<void>) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { job.current?.abort(); if (timer.current) clearTimeout(timer.current); }, []);
  async function stop() {
    const finish = end.current;
    end.current = null;
    if (timer.current) clearTimeout(timer.current);
    if (!finish) {
      job.current?.abort();
      setState("idle");
      return;
    }
    setState("processing");
    try { await finish(); }
    finally { setState("idle"); }
  }
  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      setError(t("Microphone unavailable.", "Micrófono no disponible."));
      return;
    }
    if (!window.confirm(t("Send your question audio to OpenAI for transcription?", "¿Enviar el audio de tu pregunta a OpenAI para transcribirlo?"))) return;
    const controller = new AbortController();
    job.current = controller;
    setError("");
    setState("opening");
    void unlockPlayback().catch(() => {});
    try {
      const transport = await recordSegments(async (audio) => {
        const result = await audioSegment(audio, language, token, controller.signal, "transcribe");
        if (!controller.signal.aborted && result.source.trim()) onText(result.source.trim().slice(0, 1000));
        else if (!controller.signal.aborted) setError(t("No speech was detected.", "No se detectó voz."));
      }, () => setError(t("Could not transcribe this question.", "No se pudo transcribir la pregunta.")),
      controller.signal, { context: outputContext(), level: () => {} });
      if (controller.signal.aborted) return;
      end.current = transport.stop;
      setState("recording");
      timer.current = setTimeout(() => void stop(), 8000);
    } catch {
      if (!controller.signal.aborted) setError(t("Could not open the microphone.", "No se pudo abrir el micrófono."));
      if (job.current === controller) setState("idle");
    }
  }

  const active = state === "opening" || state === "recording";
  return <div className="voice-question">
    <button type="button" className="quiet icon-button" disabled={state === "processing"}
      aria-label={active ? t("Stop recording", "Detener grabación") : t("Dictate question", "Dictar pregunta")}
      onClick={() => active ? void stop() : void start()}>{active ? <Square size={16} /> : <Mic size={18} />}</button>
    {(state === "processing" || error) && <span role="status">{error || t("Transcribing…", "Transcribiendo…")}</span>}
  </div>;
}
