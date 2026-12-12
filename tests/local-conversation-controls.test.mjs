import assert from "node:assert/strict";
import { test } from "node:test";
import { conversationControls, followsLatest, swapConversationLanguages } from "../lib/local-conversation-controls.ts";

test("continuous processing and reconnecting keep the mic controls, composer and replay gated", () => {
  for (const state of ["opening", "listening", "translating", "playing", "reconnecting"]) {
    const controls = conversationControls(state, true, true);
    assert.equal(controls.canRecord, false, state);
    assert.equal(controls.canReplay, false, state);
    assert.equal(controls.canWrite, false, state);
    assert.equal(controls.canPause, true, state);
    assert.equal(controls.canEnd, true, state);
  }
});

test("paused sessions allow writing and replay without turning on capture", () => {
  const paused = conversationControls("paused", false, true);
  assert.equal(paused.canRecord, false);
  assert.equal(paused.canWrite, true);
  assert.equal(paused.canReplay, true);
  assert.equal(paused.canEnd, true);
  assert.equal(conversationControls("ready", false, false).canEnd, false);
  assert.equal(conversationControls("saving", false, true).canReplay, false);
});

test("swapping reverses both language directions and preserves each voice", () => {
  const first = { language: "en", source: "es", voice: "coral" };
  const second = { language: "fr", source: "auto", voice: "marin" };
  const swapped = swapConversationLanguages([first, second]);
  assert.deepEqual(swapped, [{ language: "fr", source: "auto", voice: "coral" }, { language: "en", source: "es", voice: "marin" }]);
  assert.deepEqual(swapConversationLanguages(swapped), [first, second]);
});

test("the transcript follows new turns only when the reader is near the bottom", () => {
  assert.equal(followsLatest(450, 150, 620), true);
  assert.equal(followsLatest(40, 150, 620), false);
});
