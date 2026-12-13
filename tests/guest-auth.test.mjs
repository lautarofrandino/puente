import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureGuestSession } from "../lib/guest-auth.ts";

test("concurrent visits reuse one guest and an existing linked identity wins", async () => {
  let session = null;
  let created = 0;
  const client = { auth: {
    getSession: async () => ({ data: { session } }),
    signInAnonymously: async () => {
      created++;
      session = { user: { id: "same", is_anonymous: true } };
      return { data: { session } };
    }
  }};
  const [a,b] = await Promise.all([ensureGuestSession(client), ensureGuestSession(client)]);
  assert.equal(a,b);
  session = { user: { id: "same", is_anonymous: false } };
  assert.equal(await ensureGuestSession(client), session);
  assert.equal(created, 1);
});

test("a failed session lookup never replaces an identity and can be retried", async () => {
  const client = { auth: { getSession: async () => ({ error: new Error("offline") }) } };
  await assert.rejects(ensureGuestSession(client), /offline/);
  client.auth.getSession = async () => ({ data: { session: { user: { id: "existing" } } } });
  assert.equal((await ensureGuestSession(client)).user.id, "existing");
});
