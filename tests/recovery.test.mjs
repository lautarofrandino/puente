import assert from "node:assert/strict";
import { test } from "node:test";
import { conversationOutboxPrefix, recoverConversations } from "../lib/conversation-checkpoint.ts";

function fixture() {
  const storage = {};
  Object.defineProperties(storage, {
    getItem: { value: (key) => storage[key] },
    removeItem: { value: (key) => delete storage[key] },
  });
  const put = (owner, id, ttl = 60000) => {
    const key = conversationOutboxPrefix(owner) + id;
    storage[key] = JSON.stringify({
      expiresAt: Date.now() + ttl,
      checkpoint: { id, segments: [{ source: "Hola" }] },
    });
    return key;
  };
  return { storage, put, job: new AbortController() };
}
test("conversation retry isolates owners and removes expired or acknowledged copies", async () => {
  const { storage, put, job } = fixture();
  put("a", "expired", -1);
  put("a", "allowed");
  const other = put("b", "foreign");
  const invalid = put("a", "mismatch");
  storage[invalid] = storage[other];
  const sent = [];
  await recoverConversations(storage, "a", job.signal, async (item) => sent.push(item.id));
  assert.deepEqual(sent, ["allowed"]);
  assert.deepEqual(Object.keys(storage), [other, invalid]);
});
test("retry stops on account change while a save is in flight", async () => {
  const { storage, put, job } = fixture();
  put("a", "first");
  put("a", "second");
  const sent = [];
  await recoverConversations(storage, "a", job.signal, async (item) => {
    sent.push(item.id);
    job.abort();
  });
  assert.deepEqual(sent, ["first"]);
  assert.equal(Object.keys(storage).length, 2);
});
test("failed and superseded saves preserve the pending text", async () => {
  const { storage, put, job } = fixture();
  const old = put("a", "changed");
  const failed = put("a", "failed");
  await recoverConversations(storage, "a", job.signal, async (item) => {
    if (item.id === "failed") throw Error("offline");
    storage[old] = "newer";
  });
  assert.equal(storage[old], "newer");
  assert.ok(storage[failed]);
});

import { clearRecoveryCopies } from "../lib/conversation-checkpoint.ts";
import { draftKey } from "../lib/explore.ts";
test("confirmed single deletion only clears that owner's matching recovery records", async () => {
  const { storage, put, job } = fixture();
  put("a", "removed");
  put("a", "retained");
  const other = put("b", "removed");
  storage[draftKey("a")] = JSON.stringify({ id: "retained" });
  clearRecoveryCopies(storage, "a", draftKey("a"), "removed");
  assert.ok(storage[other]);
  assert.ok(storage[draftKey("a")]);
  const sent = [];
  await recoverConversations(storage, "a", job.signal, async (row) => sent.push(row.id));
  assert.deepEqual(sent, ["retained"]);
  clearRecoveryCopies(storage, "a", draftKey("a"), "retained");
  assert.equal(storage[draftKey("a")], undefined);
});
test("bulk personal deletion preserves preferences and other identities", () => {
  const { storage, put } = fixture();
  put("a", "1");
  put("a", "2");
  const other = put("b", "1");
  storage[draftKey("a")] = "unreadable";
  storage[draftKey("b")] = "other";
  storage.preferences = "kept";
  clearRecoveryCopies(storage, "a", draftKey("a"));
  assert.deepEqual(Object.keys(storage), [other, draftKey("b"), "preferences"]);
});
