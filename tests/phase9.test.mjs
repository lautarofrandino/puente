import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { finalKey, queuedFinals, includesCheckpoint, listeningRow } from "../lib/explore.ts";
import { findMemories, memoryTime, memoryDuration } from "../lib/memory-library.ts";
import { listeningTimings } from "../lib/interpretation.ts";
import { realtimeSpeech } from "../lib/realtime-speech.ts";
import { inspectVoiceWav } from "../lib/voice-wav.ts";

test("independent finalizations survive a second session and cleanup is scoped", () => {
  const keys = [finalKey("a", "1"), finalKey("a", "2"), finalKey("b", "1"), "other"];
  const storage = { length: keys.length, key: (i) => keys[i] };
  assert.deepEqual(queuedFinals(storage, "a"), keys.slice(0, 2));
  assert.deepEqual(queuedFinals(storage, "b", "1"), [keys[2]]);
  assert.deepEqual(queuedFinals(storage, "a", "2"), [keys[1]]);
});
test("a finalization must extend the same checkpoint and analysis requires consent", () => {
  const row = { start_ms: 0, source: "hi", translation: "hola" };
  const first = {
    id: "1",
    language: "es",
    segments: [row],
    source: "hi",
    translation: "hola",
    moments: [],
    elapsed: 30,
    event: { name: "", date: "" },
    personal: "",
  };
  const last = { ...first, segments: [{ ...row, translation: "hola mundo" }], autoAnalyze: true };
  assert.ok(includesCheckpoint(last, first));
  assert.ok(!includesCheckpoint(first, last));
  assert.ok(!includesCheckpoint({ ...last, id: "2" }, first));
  assert.equal(listeningRow(last, "1", true).notes.explore.listening.autoAnalyze, false);
  assert.equal(listeningRow(first, "2", false).notes.explore.listening.autoAnalyze, false);
  assert.equal(listeningRow(last, "3", false).notes.explore.listening.autoAnalyze, true);
});
test("chronological labels and topic filters use saved facts", () => {
  const record = {
    kind: "event",
    created_at: "2026-12-12",
    notes: {
      classification: "Energía",
      ideas: ["Idea"],
      keyPoints: ["Lesson"],
      nextSteps: ["Review"],
      explore: {
        event: { name: "Talk" },
        origin: "mic",
        listening: { elapsed: 365, startedAt: "2026-12-11" },
      },
    },
  };
  for (const filter of ["ideas", "lessons", "actions", "events", "listening"])
    assert.equal(findMemories([record], filter, "energia").length, 1);
  assert.equal(findMemories([record], "team", "").length, 0);
  assert.equal(memoryDuration(record), "6:05");
  assert.equal(memoryTime(record), "2026-12-11");
  assert.equal(memoryDuration({}), "");
});
test("capture, connection and playback timings only include observed intervals", () => {
  const meter = listeningTimings();
  meter.stage("capture", 12);
  meter.stage("queue", -1);
  for (let i = 1; i <= 20; i++) meter.stage("connect", 10 * i);
  const [connect, mic, queue] = meter.report().slice(3);
  assert.deepEqual(connect, { key: "connect", n: 20, p50: 100, p95: 190 });
  assert.equal(mic.p50, 12);
  assert.equal(queue.n, 0);
});
function syntheticSpeech(transcript, abort = false) {
  const controller = new AbortController();
  class Fake extends EventEmitter {
    constructor() {
      super();
      queueMicrotask(() => this.event({ type: "session.created" }));
    }
    event(e) {
      this.emit("message", JSON.stringify(e));
    }
    send(raw) {
      const { response } = JSON.parse(raw);
      assert.equal(response.input[0].content[0].text, "Hola");
      assert.equal(response.conversation, "none");
      if (abort) return controller.abort();
      this.event({ type: "response.output_audio.delta", delta: Buffer.alloc(4800, 2).toString("base64") });
      this.event({
        type: "response.done",
        response: { status: "completed", output: [{ content: [{ transcript }] }] },
      });
    }
    terminate() {}
  }
  return realtimeSpeech("fixture", {}, "Hola", "Spanish", "coral", controller.signal, Fake);
}
test("controlled realtime speech converts PCM into a validated WAV", async () => {
  const audio = await syntheticSpeech("¡Hola!");
  assert.equal(inspectVoiceWav(await audio.arrayBuffer()).durationMs, 100);
});
test("speech rejects rewritten input and cancellation", async () => {
  await assert.rejects(syntheticSpeech("Otra cosa"));
  await assert.rejects(syntheticSpeech("Hola", true), { name: "AbortError" });
});
test("guest migration scopes new access to teams, authenticated callers and bounded invitations", () => {
  const sql = readFileSync("supabase/migrations/20261212020000_guest_teams.sql", "utf8");
  assert.match(sql, /r.kind='team' and \(r.expires_at is null or r.expires_at>now\(\)\)/);
  assert.match(sql, /m.guest_until>now\(\)/);
  assert.match(sql, /allow_team_guests boolean not null default false/);
  assert.match(sql, /revoked_at is null and expires_at>clock_timestamp/);
  assert.match(sql, /public.puente_team_invite\(uuid,boolean\) from public,anon/);
  assert.doesNotMatch(sql, /disable row level security|grant .* to anon\b|service_role/i);
});

import { relatedMemories } from "../lib/memory-library.ts";
test("named references require transcript evidence and ambiguous projects stay unlinked", () => {
  const record = {
    id: "s",
    source: "Hablemos de Proyecto Lima",
    translation: "",
    notes: { explore: { origin: "mic" } },
  };
  const project = { id: "a", notes: { project: { id: "x", name: "Proyecto Lima" } } };
  assert.deepEqual(relatedMemories(record, [project]), [project]);
  assert.deepEqual(relatedMemories({ ...record, source: "Sin nombres" }, [project]), []);
  assert.deepEqual(
    relatedMemories(record, [project, { id: "b", notes: { project: { id: "y", name: "Proyecto Lima" } } }]),
    [],
  );
});

import {aggregate} from "../scripts/usage.mjs";
import {speechModels} from "../lib/ai-models.ts";
test("transition keeps usage from both speech models in distinct groups", async()=>{
 const rows=await aggregate(Object.values(speechModels).map(({model})=>JSON.stringify({
   model,event:"puente.usage.v1",actor:"a".repeat(64),ok:true,feature:"speech",capability:"speech"
 })));
 assert.equal(rows.length,2);
 assert.ok(rows.every(row=>row.calls===1&&row.partialUSD===null));
});
