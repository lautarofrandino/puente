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
const bilingualOnly = args.includes("--bilingual-only");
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
    if (!voice.ok) {
      const error = await voice.json().catch(() => null);
      const code = typeof error?.code === "string" && /^voice_[a-z_]+$/.test(error.code) ? error.code : "unknown";
      const provider = Number.isInteger(error?.diagnostic?.status) ? `; OpenAI HTTP ${error.diagnostic.status}` : "";
      const dbCode = error?.diagnostic?.dbCode;
      const db = typeof dbCode === "string" && /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(dbCode) ? `; Supabase ${dbCode}` : "";
      assert.fail(`Voice endpoint returned HTTP ${voice.status} (${code}${provider}${db})`);
    }
    assert.match(voice.headers.get("content-type") ?? "", /^audio\/wav/);
    const wave = Buffer.from(await voice.arrayBuffer());
    assert.ok(wave.length > 500 && wave.toString("ascii", 0, 4) === "RIFF" &&
      wave.toString("ascii", 8, 12) === "WAVE", "No playable WAV returned");
    let pcm;
    let sampleRate;
    let channels;
    for (let offset = 12; offset + 8 <= wave.length;) {
      const tag = wave.toString("ascii", offset, offset + 4);
      const length = wave.readUInt32LE(offset + 4);
      const start = offset + 8;
      if (tag === "fmt " && length >= 16 && start + 16 <= wave.length) {
        assert.equal(wave.readUInt16LE(start), 1, "Expected linear PCM");
        assert.equal(wave.readUInt16LE(start + 14), 16, "Expected 16-bit samples");
        channels = wave.readUInt16LE(start + 2);
        sampleRate = wave.readUInt32LE(start + 4);
      }
      if (tag === "data") { pcm = wave.subarray(start, start + length); break; }
      offset = start + length + (length % 2);
    }
    assert.ok(pcm?.length > 0 && sampleRate > 0 && channels > 0, "Missing PCM data");
    let peak = 0;
    for (let i = 0; i + 1 < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
    assert.ok(peak > 128, "Synthesized audio is effectively silent");
    console.log(`PASS Synthesized PCM: ${Math.round(pcm.length / (sampleRate * channels * 2) * 1000)} ms, peak ${peak}/32768. Browser output still requires listening.`);
  } else if (bilingualOnly) {
    stage = "Bidirectional text translation";
    for (const [input, language, original, expected] of [
      ["Mañana enviaré los documentos.", "en", "es", /tomorrow/i],
      ["I will send the documents tomorrow.", "es", "en", /mañana/i],
    ]) {
      const result = await call("translate", { source: input, language, identifySource: true });
      assert.equal(result.sourceLanguage, original);
      assert.match(result.translation, expected);
      console.log(`PASS Actual translation ${original} → ${language}`);
    }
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
  if (!audioFile && !voiceOnly && !bilingualOnly) {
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
