import { test } from "node:test";
import assert from "node:assert/strict";
import { PhraseBoundary } from "../lib/phrase-boundary.ts";

test("silence does not trigger a translation and a voice phrase closes after a silence gap", () => {
  const boundary = new PhraseBoundary();
  for (let i = 0; i < 200; i++) assert.equal(boundary.observe(0, 20), "idle");
  for (let i = 0; i < 15; i++) assert.equal(boundary.observe(0.025, 20), "capture");
  for (let i = 0; i < 25; i++) assert.equal(boundary.observe(0, 20), "capture");
  assert.equal(boundary.observe(0, 20), "flush");
  boundary.reset();
  assert.equal(boundary.observe(0, 20), "idle");
});

test("rejects isolated impulses and bounds uninterrupted speech", () => {
  const boundary = new PhraseBoundary(520, 800);
  assert.equal(boundary.observe(0.5, 20), "capture");
  assert.equal(boundary.observe(0, 520), "discard");
  boundary.reset();
  for (let i = 0; i < 39; i++) assert.equal(boundary.observe(0.025, 20), "capture");
  assert.equal(boundary.observe(0.025, 20), "flush");
  boundary.reset();
  assert.equal(boundary.started, false);
});
