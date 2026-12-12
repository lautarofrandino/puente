import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
function loadModule(path, replacements, env = {}) {
  const file = new URL(path, import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file.pathname,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const result = {};
  const load = createRequire(file);
  new Function("exports", "require", "process", outputText)(
    result,
    (name) => replacements[name] ?? load(name.endsWith("/private-api") ? name+".ts" : name),
    { env },
  );
  return result;
}
import { invitationCode } from "../lib/remote-room.ts";
const room = "00000000-0000-4000-8000-000000000001";
const id = "00000000-0000-4000-8000-000000000002";
test("team link and code cannot accidentally open a private link", () => {
  assert.equal(invitationCode(room, "room"), room);
  assert.equal(invitationCode("https://example.invalid/build?room=" + room, "room"), room);
  assert.equal(invitationCode("https://example.invalid/connect?connect=" + room, "room"), null);
});
const Board = loadModule("../app/project-board.tsx", {}).default;
function board(ideas, user, paused = false) {
  return renderToStaticMarkup(
    createElement(Board, {
      room,
      user,
      language: "es",
      ideas,
      paused,
      members: [{ user_id: "a", display_name: "Ana" }],
      t: (_, es) => es,
      tasks: [
        { id, author_id: "a", kind: "idea", body: "Idea A", message_id: id },
        {
          id: room,
          author_id: "a",
          kind: "task",
          body: "Entrega",
          assigned_to: "a",
          due_on: "2027-01-05",
          done: true,
        },
      ],
    }),
  );
}
test("ideas preserve source, expose edits only to author and separate tasks", () => {
  assert.match(board(true, "a"), /Editar original/);
  assert.match(board(true, "b"), /Mensaje de origen/);
  assert.match(board(true, "b"), /Crear tarea desde la idea/);
  assert.doesNotMatch(board(true, "b"), /Entrega|Editar original/);
});
test("tasks display assignee, due date and completion", () => {
  const html = board(false, "b");
  assert.match(html, /selected="">Ana/);
  assert.match(html, /selected="">Completada/);
  assert.match(html, /2027-01-05/);
  assert.doesNotMatch(html, /Idea A/);
});
function api(member) {
  const reads = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: { id } } }) },
    rpc: async (name) => ({ data: name === "puente_room_member" ? member : true }),
    from(table) {
      reads.push(table);
      return {
        select() {
          return this;
        },
        eq(k, v) {
          if (k === "is_decision") {
            assert.equal(v, true);
            return this;
          }
          assert.equal(k, "room_id");
          assert.equal(v, room);
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return { data: [{ id, body: "Entrega", summary: "Acuerdo" }] };
        },
        in(k, ids) {
          assert.deepEqual(ids, [id]);
          return { data: [{ id, body: "Entrega" }] };
        },
      };
    },
  };
  class Provider {
    async text(prompt, input) {
      if (input.tasks && !input.question) {
        assert.match(prompt, /explicit agreements/);
        return JSON.stringify({ summary: "Plan", suggestions: [" Revisar ", "", "a".repeat(241)] });
      }
      if (input.question) {
        assert.equal(input.recordedDecisions[0].body, "Entrega");
        assert.equal(input.shared[0].summary, "Acuerdo");
        assert.match(prompt, /Never infer consensus/);
        return "Acuerdo";
      }
      assert.equal(input.messages[0].body, "Entrega");
      return JSON.stringify({ translations: [{ id, text: "Delivery" }] });
    }
  }
  const load = createRequire(import.meta.url);
  const { POST } = loadModule(
    "../app/api/puente/route.ts",
    {
      "@supabase/supabase-js": { createClient: () => db },
      "../../../lib/room-translation-cache": load("../lib/room-translation-cache.ts"),
      "../../../lib/communication-provider": { CommunicationProvider: Provider },
      "../../../lib/evidence": {},
      "../../../lib/explore": {},
      "../../../lib/languages": load("../lib/languages.ts"),
    },
    {
      NEXT_PUBLIC_SUPABASE_URL: "fixture",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture",
      OPENAI_API_KEY: "fixture",
    },
  );
  return {
    reads,
    request: (operation) =>
      POST(
        new Request("https://example.invalid", {
          method: "POST",
          headers: { authorization: "Bearer fixture" },
          body: JSON.stringify({
            room,
            operation,
            ids: [id],
            board: true,
            language: "en",
            question: "Decision?",
          }),
        }),
      ),
  };
}
test("nonmember cannot query or translate board", async () => {
  const { reads, request } = api(false);
  for (const operation of ["room_translate", "room_ask", "room_summary"])
    assert.equal((await request(operation)).status, 404);
  assert.deepEqual(reads, []);
});
test("board translation loads scoped original and project Q&A uses only shared evidence", async () => {
  const { reads, request } = api(true);
  assert.deepEqual(await (await request("room_translate")).json(), {
    translations: [{ id, text: "Delivery" }],
  });
  assert.deepEqual(await (await request("room_ask")).json(), { answer: "Acuerdo" });
  assert.deepEqual(reads, [
    "puente_room_tasks",
    "puente_room_messages",
    "puente_room_tasks",
    "puente_shared_memories",
    "puente_room_tasks",
  ]);
});

test("Spanish Build landing keeps creation, invitations and search separate from Connect", () => {
  const { BuildRoom } = loadModule("../app/build-room.tsx", {
    "../lib/preferences": {},
    "./team-memory": {},
    "./remote-call-stage": {},
    "./project-board": {},
    "../lib/remote-room": {},
    "../lib/voice-errors": {},
    "../lib/playback": {},
    "../lib/communication-client": {},
    "../lib/segment-capture": {},
    "../lib/languages": createRequire(import.meta.url)("../lib/languages.ts"),
  });
  const html = renderToStaticMarkup(
    createElement(BuildRoom, {
      userId: id,
      preferences: { locale: "es", voice: "", source: "auto" },
      defaultLanguage: "es",
      t: (_, es) => es,
    }),
  );
  for (const text of [
    "Crear espacio",
    "Enlace o código",
    "Mis espacios",
    "Buscar espacios",
    "Actividad reciente",
  ])
    assert.ok(html.includes(text));
  assert.doesNotMatch(html, /Conversación privada|en línea/);
});

test("recap returns proposed tasks without a database write", async () => {
  const { reads, request } = api(true);
  assert.deepEqual(await (await request("room_summary")).json(), {
    summary: "Plan",
    suggestions: ["Revisar"],
  });
  assert.deepEqual(reads, ["puente_room_messages", "puente_room_tasks"]);
});

test("ambiguous membership never returns cached translations or room data",async()=>{
  const {request,reads}=api("unknown");
  assert.equal((await request("room_translate")).status,404);
  assert.deepEqual(reads,[]);
});

test("an offline or unverified board preserves rows without claiming to translate", () => {
  for (const ideas of [true, false]) {
    const html = board(ideas, "a", true);
    assert.match(html, /Tablero en pausa/);
    assert.match(html, ideas ? /Idea A/ : /Entrega/);
    assert.match(html, /class="primary" disabled/);
    assert.doesNotMatch(html, /Traduciendo/);
  }
});
