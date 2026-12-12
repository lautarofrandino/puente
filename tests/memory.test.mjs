import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { findMemories, memoryLabel, memoryTitle } from "../lib/memory-library.ts";
import { sessionEvidence, selectEvidence } from "../lib/evidence.ts";

const key = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const rows = ["conversation", "event", "team"].map((kind, index) => ({
  id: key(index),
  kind,
  owner_id: "me",
  created_at: "2026-12-12",
  language: "es",
  source: ["Conversación", "Clase", "Proyecto"][index],
  translation: "Translation",
  notes: {
    title: "Registro " + index,
    summary: "Resumen",
    decisions: ["Diseño azul"],
    ...(index === 1 && { explore: { event: { name: "Práctica" }, personal: "SECRETO" } }),
  },
}));
const es = (_, spanish) => spanish;

test("local search covers actions, translations and private notes across areas", () => {
  assert.deepEqual(
    rows.map((row) => memoryLabel(row, es)),
    ["Conectar", "Explorar", "Construir"],
  );
  assert.equal(memoryTitle(rows[1], es), "Registro 1");
  assert.deepEqual(findMemories(rows, "team", "AZUL diseno translation"), [rows[2]]);
  assert.deepEqual(findMemories(rows, "all", "practica Secreto"), [rows[1]]);
  assert.deepEqual(findMemories(rows, "conversation", "proyecto"), []);
});
test("long untimed memory keeps matching final content in evidence budget", () => {
  const fragments = sessionEvidence({ ...rows[2], source: "a".repeat(89000) + " decisión lunar" });
  const chosen = selectEvidence(fragments, "lunar", 13000);
  assert.ok(chosen.some((entry) => entry.text.includes("lunar")));
  assert.ok(JSON.stringify(chosen).length <= 13000);
});

function fixture(available = rows, indexes = [0, 1, 2, 99]) {
  const calls = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    rpc: async (name, args) => {
      calls.push(args.p_operation);
      return { data: true };
    },
    from(table) {
      assert.equal(table, "puente_sessions");
      const filters = {};
      return {
        select() {
          return this;
        },
        eq(key, value) {
          filters[key] = value;
          return this;
        },
        async maybeSingle() {
          assert.deepEqual(filters, { id: key(0), owner_id: "me" });
          return { data: rows[0] };
        },
        async in(field, ids) {
          assert.deepEqual(filters, { owner_id: "me" });
          assert.equal(field, "id");
          return { data: available.slice().reverse() };
        },
      };
    },
  };
  class Provider {
    async text(_, input) {
      calls.push(input.evidence);
      return JSON.stringify({ answer: "Con evidencia", indexes });
    }
  }
  const file = new URL("../app/api/puente/route.ts", import.meta.url);
  const load = createRequire(file);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mocks = {
    "@supabase/supabase-js": { createClient: () => db },
    "../../../lib/room-translation-cache": {},
    "../../../lib/communication-provider": { CommunicationProvider: Provider },
    "../../../lib/explore": {},
    "../../../lib/evidence": load("../../../lib/evidence.ts"),
    "../../../lib/languages": load("../../../lib/languages.ts"),
  };
  const route = {};
  new Function("exports", "require", "process", outputText)(route, (name) => mocks[name] ?? load(name.endsWith("/private-api") ? name+".ts" : name), {
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "fixture",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture",
      OPENAI_API_KEY: "fixture",
    },
  });
  const request = (ids) =>
    route.POST(
      new Request("https://example.invalid", {
        method: "POST",
        headers: { authorization: "Bearer fixture" },
        body: JSON.stringify({ operation: "ask", scope: "selection", id: key(0), ids, question: "Comparar" }),
      }),
    );
  return { calls, request };
}

test("comparison sends only selected transcripts in selection order and validates citations", async () => {
  const { request, calls } = fixture();
  const result = await (await request([key(0), key(2)])).json();
  assert.equal(calls[0], "ask");
  assert.deepEqual(
    calls[1].map((item) => item.text),
    ["Conversación", "Proyecto"],
  );
  assert.deepEqual(
    result.citations.map((entry) => entry.sessionId),
    [key(0), key(2)],
  );
  assert.equal(result.answer, "Con evidencia");
  assert.doesNotMatch(JSON.stringify(calls), /SECRETO|Resumen|Diseño|Registro|Clase/);
});
test("unavailable, foreign or pending item rejects entire comparison before quota", async () => {
  for (const extra of [
    [],
    [{ ...rows[1], owner_id: "other" }],
    [{ ...rows[1], notes: { explore: { listening: { pending: true } } } }],
  ]) {
    const { request, calls } = fixture([rows[0], ...extra]);
    assert.equal((await request([key(0), key(1)])).status, 404);
    assert.deepEqual(calls, []);
  }
});
test("oversize, malformed, repeated and unanchored selections are refused", async () => {
  const { request, calls } = fixture();
  for (const ids of [
    [],
    [key(0)],
    [key(0), "x"],
    [key(0), key(0)],
    [key(1), key(2)],
    Array.from({ length: 7 }, (_, i) => key(i)),
  ])
    assert.equal((await request(ids)).status, 400);
  assert.deepEqual(calls, []);
});
test("answers without a valid reference are suppressed", async () => {
  const { request, calls } = fixture(rows, [41, -1]);
  const result = await (await request([key(0), key(1)])).json();
  assert.doesNotMatch(JSON.stringify(calls), /SECRETO/);
  assert.equal(result.answer, "");
  assert.deepEqual(result.citations, []);
});

import { persistMemory } from "../lib/memory-adapter.ts";

test("team copies never fall back to an unscoped event when the team RPC is missing", async () => {
  const calls = [];
  const db = {
    rpc: async (name, payload) => {
      calls.push([name, payload.p_room]);
      return { error: { code: "PGRST202" } };
    },
  };
  const result = await persistMemory(db, { id: key(1), roomId: key(2), moments: [1], segments: [] });
  assert.equal(result.error.code, "PGRST202");
  assert.deepEqual(calls, [["puente_save_room_memory", key(2)]]);
});

test("personal event and marked listening session retain their separate persistence paths", async () => {
  const calls = [];
  const db = { rpc: async (name) => calls.push(name) };
  await persistMemory(db, { id: key(1), segments: [] });
  await persistMemory(db, { id: key(2), segments: [], moments: [1] });
  assert.deepEqual(calls, ["puente_save_session", "connection_save_event"]);
});
