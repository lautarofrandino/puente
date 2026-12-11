import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const names = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "OPENAI_API_KEY"];
const { PUENTE_TEST_EMAIL: email, PUENTE_TEST_PASSWORD: password } = process.env;
if (Boolean(email) !== Boolean(password)) {
  console.error("Set both test-account variables or omit both for a guest smoke test.");
  process.exit(1);
}
const missing = names.filter((name) => !process.env[name]?.trim());
if (missing.length) {
  console.error(`Missing settings: ${missing.join(", ")}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const realtimeOnly = args.includes("--realtime-only");
const voiceOnly = args.includes("--voice-only");
const audioFile = args.find((arg) => arg.startsWith("--audio-only="))?.slice("--audio-only=".length);
const origin = new URL(args.find((arg) => !arg.startsWith("--")) ?? "http://localhost:3000");
const stored = new Map();
const storage = {
  getItem: (key) => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, value),
  removeItem: (key) => stored.delete(key),
};
const connect = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  { auth: { storage, persistSession: true, autoRefreshToken: false } });
const db = connect();
const id = crypto.randomUUID();
const source = "Ana from Green Lab will send the workshop slides on Friday. She asked whether a Spanish edition is possible.";
let saved = false;
let stage = "Supabase Auth";

try {
  const { data, error } = email
    ? await db.auth.signInWithPassword({ email, password })
    : await db.auth.signInAnonymously();
  assert.ok(data.session && !error, `Authentication failed (${error?.code ?? error?.name ?? "no session"})`);
  if (!email) assert.equal(data.user?.is_anonymous, true);
  const resumed = await connect().auth.getSession();
  assert.equal(resumed.data.session?.user.id, data.session.user.id);
  console.log("PASS Auth session persisted across client instances");
  const call = async (operation, fields) => {
    const response = await fetch(new URL("/api/puente", origin), {
      method: "POST",
      headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ operation, ...fields }),
      signal: AbortSignal.timeout(65_000),
    });
    const result = await response.json().catch(() => null);
    const diagnostic = operation === "live" && result?.diagnostic
      ? ` | OpenAI ${JSON.stringify(result.diagnostic)}` : "";
    assert.ok(response.ok, `${operation} returned HTTP ${response.status}${diagnostic}`);
    return result;
  };
  const check = (error) => assert.ok(!error, `Supabase returned ${error?.code ?? "an error"}`);

  console.log("PASS Supabase Auth");
  if (voiceOnly) {
    stage = "Synthesized voice";
    const voice = await fetch(new URL("/api/puente/voice", origin), {
      method: "POST", signal: AbortSignal.timeout(25_000),
      headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ language: "es", text: "Esta es tu prueba de audio de Puente." }),
    });
    assert.ok(voice.ok, `Voice endpoint returned HTTP ${voice.status}`);
    assert.match(voice.headers.get("content-type") ?? "", /^audio\/mpeg/);
    assert.ok((await voice.arrayBuffer()).byteLength > 500, "No usable audio returned");
    console.log("PASS OpenAI returned synthesized audio");
  } else if (audioFile) {
    stage = "Audio segment";
    const form = new FormData();
    form.set("audio", new Blob([await readFile(audioFile)], { type: "audio/wav" }), "segment.wav");
    form.set("language", "es");
    const response = await fetch(new URL("/api/puente/audio", origin), {
      method: "POST", headers: { Authorization: `Bearer ${data.session.access_token}` },
      body: form, signal: AbortSignal.timeout(65_000),
    });
    assert.ok(response.ok, `Audio fallback returned HTTP ${response.status}`);
    const result = await response.json();
    assert.ok(result.source?.trim() && result.translation?.trim(), "No source and translated captions returned");
    console.log("PASS Real audio transcription and translation");
  } else if (!realtimeOnly) {
    stage = "Supabase table";
    check((await db.from("puente_sessions").select("id").limit(1)).error);
    console.log("PASS Supabase session table");
    stage = "OpenAI translation";
    const { translation } = await call("translate", { language: "es", source });
    assert.match(translation, /viernes/i);
    console.log("PASS OpenAI text translation");
    stage = "Database write";
    check((await db.rpc("puente_save_session", { p_id: id, p_language: "es", p_source: source,
      p_translation: translation, p_segments: [{ start_ms: 0, source, translation }] })).error);
    saved = true;
    const segment = await db.from("puente_segments").select("source,translation").eq("session_id", id).single();
    check(segment.error);
    assert.deepEqual(segment.data, { source, translation });
    console.log("PASS Transcript segments persisted");
    stage = "OpenAI summary";
    const { notes } = await call("summarize", { id });
    assert.ok(notes?.title && notes.summary && Array.isArray(notes.tasks));
    console.log("PASS OpenAI summary");
    stage = "Database history";
    const { data: row, error: readError } = await db.from("puente_sessions")
      .select("source,translation,notes").eq("id", id).single();
    check(readError);
    assert.equal(row.source, source);
    assert.equal(row.translation, translation);
    assert.deepEqual(row.notes, notes);
    console.log("PASS Transcript and notes persisted in history");
    stage = "Question about the session";
    const { answer } = await call("ask", { id, question: "¿Qué día enviará Ana las diapositivas?" });
    assert.match(answer, /viernes/i);
    console.log("PASS Grounded question");
  }
  if (!audioFile && !voiceOnly) {
    stage = "Realtime credential";
    const { value } = await call("live", { language: "es" });
    assert.ok(typeof value === "string" && value.length > 12);
    console.log("PASS Realtime ephemeral credential. Microphone and WebRTC still require the browser.");
  }
} catch (error) {
  console.error(`FAIL ${stage}: ${error instanceof assert.AssertionError ? error.message.split("\n")[0] : error.name}`);
  process.exitCode = 1;
} finally {
  if (saved) {
    const { error } = await db.from("puente_sessions").delete().eq("id", id);
    if (error) {
      console.error("FAIL Could not delete the smoke-test session.");
      process.exitCode = 1;
    }
  }
}
