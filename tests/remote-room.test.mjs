import assert from "node:assert/strict";
import { test } from "node:test";
import { invitationCode, roomErrorCode } from "../lib/remote-room.ts";

test("extracts the private invitation from a link or a raw code", () => {
  const code = "00000000-0000-4000-8000-000000000001";
  assert.equal(invitationCode(` ${code} `), code);
  assert.equal(invitationCode(`https://puente.invalid/connect?connect=${code}&mode=messages`), code);
  assert.equal(invitationCode(`https://puente.invalid/connect?room=${code}`), null);
  assert.equal(invitationCode("does not parse://foo"), null);
});

test("room diagnostics accept SQLSTATE and PostgREST codes and discard arbitrary provider text", () => {
  assert.equal(roomErrorCode({ code: "42703" }), "42703");
  assert.equal(roomErrorCode({ code: "PGRST202" }), "PGRST202");
  assert.equal(roomErrorCode({ code: "invalid data" }), undefined);
});
