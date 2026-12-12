import assert from "node:assert/strict";
import { test } from "node:test";
import { realtimeTranscriptEvents } from "../lib/realtime-events.ts";

test("accepts translation and source events and discards repeat event IDs", () => {
  const accept = realtimeTranscriptEvents();
  const source = { type: "session.input_transcript.delta", delta: "Hola", event_id: "one", elapsed_ms: 12 };
  assert.deepEqual(accept(source), { side: "source", delta: "Hola", elapsedMs: 12 });
  assert.equal(accept(source), null);
  assert.deepEqual(accept({ type: "session.output_transcript.delta", delta: "Hello", event_id: "two" }),
    { side: "translation", delta: "Hello", elapsedMs: undefined });
  assert.equal(accept({ type: "response.output_text.delta", delta: "wrong endpoint" }), null);
});

test("bounds deduplication by event IDs and does not suppress repeated legitimate text", () => {
  const accept = realtimeTranscriptEvents(2);
  const event = (id) => ({ type: "session.output_transcript.delta", event_id: id, delta: "yes" });
  assert.ok(accept(event("a")));
  assert.ok(accept(event("b")));
  assert.ok(accept(event("c")));
  assert.equal(accept(event("c")), null);
  assert.ok(accept(event("a")));
  assert.ok(accept({ type: "session.output_transcript.delta", delta: "yes" }));
});
