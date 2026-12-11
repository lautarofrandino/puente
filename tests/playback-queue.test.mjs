import assert from "node:assert/strict";
import { test } from "node:test";
import { playbackQueue } from "../lib/playback-queue.ts";

const flush = () => new Promise((resolve) => setImmediate(resolve));

test("playback stays sequential and bounds pending clips", async () => {
  const heard = [];
  const releases = [];
  const queue = playbackQueue(async (clip) => {
    heard.push(clip);
    await new Promise((resolve) => releases.push(resolve));
  }, 1);
  assert.equal(queue.enqueue("first"), true);
  assert.equal(queue.enqueue("second"), true);
  assert.equal(queue.enqueue("overflow"), false);
  assert.deepEqual(heard, ["first"]);
  releases.shift()();
  await flush();
  assert.deepEqual(heard, ["first", "second"]);
  releases.shift()();
});

test("stop aborts the active clip and clears pending playback", async () => {
  const heard = [];
  let cancelled = false;
  const queue = playbackQueue(async (clip, signal) => {
    heard.push(clip);
    await new Promise((resolve) => signal.addEventListener("abort", () => {
      cancelled = true;
      resolve();
    }, { once: true }));
  }, 2);
  queue.enqueue("active");
  queue.enqueue("pending");
  queue.stop();
  await flush();
  assert.equal(cancelled, true);
  assert.deepEqual(heard, ["active"]);
});
