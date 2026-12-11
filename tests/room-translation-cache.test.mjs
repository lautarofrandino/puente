import assert from "node:assert/strict";
import { test } from "node:test";
import { cachedRoomTranslations } from "../lib/room-translation-cache.ts";

const a = { id: "a", body: "Hello" };
const b = { id: "b", body: "Bye" };
const translated = (messages) => messages.map(({ id, body }) => ({ id, text: `Translated ${body}` }));

test("concurrent receivers share overlapping messages for the same target", async () => {
  const batches = [];
  const render = async (messages) => {
    batches.push(messages.map(({ id }) => id));
    return translated(messages);
  };
  const [one, two] = await Promise.all([
    cachedRoomTranslations("overlap", "es", [a], render),
    cachedRoomTranslations("overlap", "es", [a, b], render),
  ]);
  assert.deepEqual(batches, [["a"], ["b"]]);
  assert.deepEqual(one, translated([a]));
  assert.deepEqual(two, translated([a, b]));
  assert.deepEqual(await cachedRoomTranslations("overlap", "es", [a], render), one);
  assert.equal(batches.length, 2);
});

test("rooms, target languages and source revisions have separate cache keys", async () => {
  let calls = 0;
  const render = async (messages) => { calls++; return translated(messages); };
  await cachedRoomTranslations("one", "de", [a], render);
  await cachedRoomTranslations("two", "de", [a], render);
  await cachedRoomTranslations("one", "es", [a], render);
  await cachedRoomTranslations("one", "de", [{ ...a, body: "Hello again" }], render);
  assert.equal(calls, 4);
});

test("upstream failures and missing translations can be retried", async () => {
  await assert.rejects(cachedRoomTranslations("retry", "es", [a], async () => { throw new Error("failed"); }));
  assert.deepEqual(await cachedRoomTranslations("retry", "es", [a], async () => [{ id: "wrong", text: "bad" }]), []);
  assert.deepEqual(await cachedRoomTranslations("retry", "es", [a], async (messages) => translated(messages)), translated([a]));
});
