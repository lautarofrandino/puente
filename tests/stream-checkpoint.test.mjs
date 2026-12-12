import assert from "node:assert/strict";
import { test } from "node:test";
import { streamCheckpoint } from "../lib/stream-checkpoint.ts";

test("waits for both tracks and consumes committed text only once", () => {
  const take = streamCheckpoint();
  assert.equal(take({ source: "Hola.", translation: "Hel" }), null);
  const live = { source: "Hola. Segu", translation: "Hello. Nex" };
  assert.deepEqual(take(live), { source: "Hola.", translation: "Hello." });
  assert.deepEqual(take.pending(live), { source: " Segu", translation: " Nex" });
  assert.equal(take(live), null);
  assert.deepEqual(take({ source: "Hola. Seguimos.", translation: "Hello. Next." }), {
    source: "Seguimos.", translation: "Next.",
  });
});

test("a drained connection can commit the remaining aligned tracks without punctuation", () => {
  const take = streamCheckpoint();
  const live = { source: "Gracias", translation: "Thank you" };
  assert.equal(take(live), null);
  assert.deepEqual(take(live, true), live);
  assert.equal(take(live, true), null);
});

test("supports sentence boundaries in Japanese and retains the pending opposite track", () => {
  const take = streamCheckpoint();
  assert.equal(take({ source: "こんにちは。", translation: "" }), null);
  assert.deepEqual(take({ source: "こんにちは。次", translation: "Hello. More" }), {
    source: "こんにちは。", translation: "Hello.",
  });
});
