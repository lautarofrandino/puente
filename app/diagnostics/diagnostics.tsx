"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { audioSegment, communicationRequest, CommunicationError } from "../../lib/communication-client";
import { ensureGuestSession } from "../../lib/guest-auth";
import { languages, type Language } from "../../lib/languages";
import { persistMemory } from "../../lib/memory-adapter";
import { enqueueVoice, outputContext, stopPlayback, unlockPlayback } from "../../lib/playback";
import { listen } from "../../lib/realtime";
import { recordSegments } from "../../lib/segment-capture";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const db = url && key ? createClient(url, key) : null;
const token = async () => (await db?.auth.getSession())?.data.session?.access_token;
type Status = "idle" | "opening" | "recording" | "processing";
type Result = { label: string; value: string };

export default function Diagnostics() {
  const [auth, setAuth] = useState("Connecting to Supabase…");
  const [ready, setReady] = useState(false);
  const [language, setLanguage] = useState<Language>("es");
  const [voice, setVoice] = useState("openai:coral");
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [source, setSource] = useState("");
  const [translation, setTranslation] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const meter = useRef<HTMLMeterElement>(null);
  const peak = useRef(0);
  const audio = useRef<HTMLAudioElement>(null);
  const controller = useRef<AbortController | null>(null);
  const end = useRef<(() => Promise<void>) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let current = true;
    if (!db) setAuth("Supabase environment is missing.");
    else void ensureGuestSession(db).then(() => {
      if (current) { setAuth("Supabase Auth connected."); setReady(true); }
    }).catch(() => { if (current) setAuth("Supabase Auth could not connect."); });
    return () => {
      current = false;
      controller.current?.abort();
      if (timer.current) clearTimeout(timer.current);
      stopPlayback();
    };
  }, []);

  function log(label: string, value: string) {
    setResults((items) => [...items.slice(-49), { label, value }]);
  }

  function elapsed(label: string, value: number) {
    log(label, `${Math.round(value)} ms`);
  }

  function report(error: unknown) {
    if (error instanceof CommunicationError) {
      log("Error", [`HTTP ${error.status}`, error.message,
        error.diagnostic ? JSON.stringify(error.diagnostic) : ""].filter(Boolean).join(" · "));
    } else if (error instanceof DOMException && error.name === "NotAllowedError") {
      log("Error", "Microphone access was denied.");
    } else log("Error", "The selected stage could not complete.");
  }

  function level(value: number) {
    peak.current = Math.max(peak.current, value);
    if (meter.current) meter.current.value = value;
  }

  function startJob() {
    controller.current?.abort();
    const job = new AbortController();
    controller.current = job;
    return job;
  }

  async function stop() {
    const finish = end.current;
    end.current = null;
    if (timer.current) clearTimeout(timer.current);
    if (!finish) {
      controller.current?.abort();
      setStatus("idle");
      return;
    }
    audio.current?.pause();
    stopPlayback();
    setStatus("processing");
    try { await finish(); }
    catch (error) { report(error); }
    finally {
      controller.current?.abort();
      log("Peak input", `${Math.round(peak.current * 100)}% of the display scale`);
      setStatus("idle");
    }
  }

  async function textTest(realtime: boolean) {
    const job = startJob();
    setStatus("processing");
    const started = performance.now();
    try {
      const response = await communicationRequest("", realtime
        ? { operation: "live", language }
        : { operation: "translate", language, source }, token, job.signal);
      const result = await response.json();
      if (job.signal.aborted) return;
      if (realtime) {
        if (typeof result.value !== "string") throw new Error("Missing credential");
        elapsed("Ephemeral credential round trip", performance.now() - started);
      } else {
        setTranslation(result.translation);
        elapsed("Text translation round trip", performance.now() - started);
      }
    } catch (error) { if (!job.signal.aborted) report(error); }
    finally { if (controller.current === job) setStatus("idle"); }
  }

  async function capture(mode: "transcribe" | "translate" | "realtime") {
    if (!consent) return;
    const remote = audio.current;
    if (!remote) return;
    const job = startJob();
    const started = performance.now();
    stopPlayback();
    void unlockPlayback().catch(() => {});
    setConsent(false);
    setStatus("opening");
    setSource("");
    setTranslation("");
    peak.current = 0;
    try {
      let firstCaption = false;
      const control = mode === "realtime" ? await listen(
        async () => {
          const requested = performance.now();
          const response = await communicationRequest("", { operation: "live", language }, token, job.signal);
          const { value } = await response.json();
          elapsed("Ephemeral credential round trip", performance.now() - requested);
          if (typeof value !== "string") throw new Error("Missing credential");
          return value;
        }, remote, (side, delta) => {
          if (!firstCaption) { firstCaption = true; elapsed("First caption from request", performance.now() - started); }
          (side === "source" ? setSource : setTranslation)((text) => text + delta);
        }, () => {
          log("Realtime", "Connection ended.");
          if (end.current) void stop();
          else { job.abort(); setStatus("idle"); }
        }, job.signal, { context: outputContext(), level, outputBlocked: () => log("Playback", "Browser refused remote audio.") },
      ) : await recordSegments(async (blob) => {
        const result = await audioSegment(blob, language, token, job.signal, mode);
        if (job.signal.aborted) return;
        setSource(result.source);
        setTranslation(result.translation);
        if (result.sourceLanguage) log("Detected source", result.sourceLanguage);
        if (!result.source) log("Transcription", "No speech detected.");
        for (const [stage, ms] of Object.entries(result.timings)) elapsed(stage, ms);
      }, report, job.signal, { context: outputContext(), level });
      if (job.signal.aborted) { await control.stop(); return; }
      end.current = control.stop;
      elapsed("Microphone and transport ready", performance.now() - started);
      setStatus("recording");
      timer.current = setTimeout(() => void stop(), mode === "realtime" ? 25_000 : 5500);
    } catch (error) {
      if (!job.signal.aborted) report(error);
      if (controller.current === job) setStatus("idle");
    }
  }

  function play() {
    stopPlayback();
    const started = performance.now();
    void unlockPlayback().catch(() => {});
    enqueueVoice({
      text: translation || source, language, voice, token,
      onTiming: (timings) => {
        for (const [stage, ms] of Object.entries(timings)) elapsed(stage, ms);
      },
      onPlaying: (playing) => {
        if (playing) elapsed("Playback started from click", performance.now() - started);
      },
      onError: () => log("Playback", "OpenAI audio and compatible browser voice unavailable."),
    });
  }

  async function memoryTest() {
    if (!db || !source.trim()) return;
    const started = performance.now();
    const id = crypto.randomUUID();
    setStatus("processing");
    let saved = false;
    try {
      const { error } = await persistMemory(db, { id, language, source, translation,
        segments: [{ start_ms: 0, source, translation }] });
      if (error) throw error;
      saved = true;
      const result = await db.from("puente_segments").select("source,translation").eq("session_id", id).single();
      if (result.error || result.data.source !== source || result.data.translation !== translation) throw new Error("Unexpected saved segment");
      elapsed("Memory write and read", performance.now() - started);
    } catch (error) { report(error); }
    finally {
      if (saved) {
        const { error } = await db.from("puente_sessions").delete().eq("id", id);
        log("Memory cleanup", error ? "Could not delete diagnostic session." : "Diagnostic session deleted.");
      }
      setStatus("idle");
    }
  }

  const busy = status !== "idle";
  return <main className="content stack">
    <a href="/">← PUENTE</a>
    <h1>Communication diagnostics</h1>
    <p role="status">{auth} · {status}</p>
    <p>Use authorized audio. Audio is transient. The memory check writes the current text and deletes its test session.</p>
    <section className="surface stack">
      <label>Target language<select disabled={busy} value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
        {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select></label>
      <label>Voice<select value={voice} onChange={(event) => setVoice(event.target.value)}>
        {["coral", "alloy", "marin", "cedar"].map((name) => <option key={name} value={`openai:${name}`}>{name}</option>)}
      </select></label>
      <label>Source<textarea value={source} maxLength={6000} onChange={(event) => setSource(event.target.value)} /></label>
      <label>Translation<textarea value={translation} onChange={(event) => setTranslation(event.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} />I have permission to send this microphone audio to OpenAI.</label>
      <label>Microphone level<meter ref={meter} min={0} max={1} value={0} /></label>
      <div className="actions">
        <button disabled={!ready || busy || !source.trim()} onClick={() => void textTest(false)}>Translate text</button>
        <button disabled={!ready || busy} onClick={() => void textTest(true)}>Check Realtime credential</button>
        <button disabled={!ready || busy || !consent} onClick={() => void capture("transcribe")}>Record and transcribe</button>
        <button disabled={!ready || busy || !consent} onClick={() => void capture("translate")}>Record and translate</button>
        <button disabled={!ready || busy || !consent} onClick={() => void capture("realtime")}>Open Realtime audio</button>
        <button disabled={status !== "opening" && status !== "recording"} onClick={() => void stop()}>Stop microphone</button>
      </div>
      <div className="actions">
        <button disabled={busy || (!translation.trim() && !source.trim())} onClick={play}>Play synthesized voice</button>
        <button onClick={() => { stopPlayback(); audio.current?.pause(); }}>Stop sound</button>
        <button disabled={!ready || busy || !source.trim()} onClick={() => void memoryTest()}>Verify save and delete of this text</button>
      </div>
    </section>
    <section className="surface stack" aria-label="Measured stages">
      <h2>Measurements</h2>
      <p>A playback callback confirms scheduling in the browser. Verify audible sound on your device.</p>
      {results.map((result, index) => <p key={index}><strong>{result.label}</strong> · {result.value}</p>)}
    </section>
    <audio ref={audio} autoPlay playsInline controls />
  </main>;
}
