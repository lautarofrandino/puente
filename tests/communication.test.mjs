import { test } from "node:test";
import assert from "node:assert/strict";
import { VoiceActivity } from "../lib/voice-activity.ts";
import { CommunicationError, readTimings, retryAudioRequest } from "../lib/communication-client.ts";

test("voice activity rejects silence and short impulses and resets between segments", () => {
  const vad = new VoiceActivity(16000);
  assert.equal(vad.observe(new Float32Array(8000)), 0);
  assert.equal(vad.take(), false);
  vad.observe(new Float32Array(500).fill(0.05));
  assert.equal(vad.take(), false);
  assert.ok(vad.observe(new Float32Array(3200).fill(0.05)) > 0);
  assert.equal(vad.take(), true);
  assert.equal(vad.take(), false);
});

test("retry is bounded and preserves client and authorization errors", async () => {
  const signal = new AbortController().signal;
  let calls = 0;
  assert.equal(await retryAudioRequest(async () => {
    if (++calls === 1) throw new CommunicationError("upstream", 502);
    return "restored";
  }, signal, 0), "restored");
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(retryAudioRequest(async () => {
    calls++;
    throw new CommunicationError("limited", 429);
  }, signal, 0));
  assert.equal(calls, 1);
});

test("cancellation during retry prevents a second provider request", async () => {
  const controller = new AbortController();
  let calls = 0;
  const action = retryAudioRequest(async () => {
    calls++;
    throw new TypeError("network");
  }, controller.signal, 100);
  await new Promise((resolve) => setTimeout(resolve, 5));
  controller.abort();
  await assert.rejects(action, { name: "AbortError" });
  assert.equal(calls, 1);
});

test("only expected numerical stage timings are surfaced", () => {
  assert.deepEqual(readTimings("transcription;dur=124.5, translation;dur=20, other;dur=2, speech_headers;dur=xyz"),
    { transcription: 124.5, translation: 20 });
});

test("audio retries transient failures but does not resubmit rejected provider requests", async () => {
  for (const status of [400, 401, 403, 404, 408, 413, 429, 500, 503]) {
    let calls = 0;
    const rejection = new CommunicationError("provider", 502, { status });
    await assert.rejects(retryAudioRequest(async () => {
      calls++;
      throw rejection;
    }, new AbortController().signal, 0), error => error === rejection);
    assert.equal(calls, status === 408 || status >= 500 ? 2 : 1, String(status));
  }
});
