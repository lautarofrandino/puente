import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { boundedBody } from "../lib/private-api.ts";
import config from "../next.config.mjs";

// Load the route, provider and Supabase SDK together. No network or user environment.
const env = {
  NEXT_PUBLIC_SUPABASE_URL: "https://db.invalid",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture",
  OPENAI_API_KEY: "provider-fixture",
};
const cache = new Map();
let speechSocket;
function load(file) {
  if (cache.has(file.href)) return cache.get(file.href);
  const mod = {};
  cache.set(file.href, mod);
  const req = createRequire(file);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  new Function("exports", "require", "process", outputText)(
    mod,
    (name) =>
      name === "next/dist/compiled/ws" && speechSocket
        ? speechSocket
        : name.startsWith(".")
          ? load(new URL(name + ".ts", file))
          : req(name),
    { env },
  );
  return mod;
}
function wave() {
  const data = Buffer.alloc(44 + 3200);
  data.write("RIFF");
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(16000, 24);
  data.writeUInt32LE(32000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(3200, 40);
  data.writeInt16LE(4000, 44);
  return data;
}
function audio(wav = wave()) {
  const body = new FormData();
  body.set("audio", new Blob([wav], { type: "audio/wav" }), "segment.wav");
  body.set("language", "es");
  body.set("purpose", "transcribe");
  return body;
}
const text = { operation: "translate", language: "es", source: "Hello" };
const voice = { language: "es", text: "Hola" };
const call = (path, body, auth = true) => {
  const route = load(new URL("../app/api/puente" + path + "/route.ts", import.meta.url));
  return route.POST(
    new Request("https://app.invalid/api/puente" + path, {
      method: "POST",
      headers: auth ? { authorization: "Bearer fixture" } : {},
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  );
};
function setup(t, { quota = true, invalid = false, missing = false, fail = false } = {}) {
  const log = { auth: 0, quota: [], provider: [], headers: [] };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    const path = target.pathname;
    if (target.hostname === "db.invalid") {
      if (path === "/auth/v1/user") {
        log.auth++;
        return invalid
          ? Response.json({ message: "expired" }, { status: 401 })
          : Response.json({ id: "fixture-user" });
      }
      if (path.startsWith("/rest/v1/rpc/")) {
        log.quota.push([path.split("/").at(-1), JSON.parse(options.body ?? "{}")]);
        return missing ? Response.json({ code: "PGRST202" }, { status: 404 }) : Response.json(quota);
      }
    }
    if (target.hostname === "api.openai.com") {
      log.provider.push(path);
      log.headers.push(new Headers(options.headers));
      if (fail) throw Error("sensitive submitted content");
      if (path === "/v1/audio/speech") return new Response(wave());
      if (path === "/v1/audio/transcriptions") return Response.json({ text: "Hello" });
      if (path === "/v1/realtime/translations/client_secrets")
        return Response.json({ value: "ephemeral-fixture" });
      if (path === "/v1/responses") {
        assert.equal(JSON.parse(options.body).store, false);
        assert.equal(JSON.parse(options.body).model, models.textTranslation.model);
        assert.deepEqual(JSON.parse(options.body).reasoning, { effort: "none" });
        return Response.json({
          status: "completed",
          usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 20 }, output_tokens: 10 },
          output: [{ content: [{ type: "output_text", text: "Hola" }] }],
        });
      }
    }
    throw Error("Unexpected URL");
  });
  return log;
}
function status(response, expected) {
  assert.equal(response.status, expected);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
}
test("text, realtime, transcription and synthesis traverse SDK and provider with synthetic HTTP", async (t) => {
  const log = setup(t);
  const translated = await call("", text);
  status(translated, 200);
  assert.equal((await translated.json()).translation, "Hola");
  const realtime = await call("", { operation: "live", language: "es" });
  status(realtime, 200);
  assert.equal((await realtime.json()).value, "ephemeral-fixture");
  const segment = await call("/audio", audio());
  status(segment, 200);
  assert.equal((await segment.json()).source, "Hello");
  const speech = await call("/voice", voice);
  status(speech, 200);
  assert.equal(speech.headers.get("content-type"), "audio/wav");
  assert.deepEqual(Buffer.from(await speech.arrayBuffer()), wave());
  assert.deepEqual(
    log.quota.map(([rpc, body]) => body.p_operation ?? rpc),
    ["translate", "live", "translate", "puente_consume_voice"],
  );
  assert.equal(log.auth, 4);
  assert.equal(log.provider.length, 4);
  for (const headers of log.headers) assert.match(headers.get("openai-safety-identifier"), /^[a-f0-9]{64}$/);
});
test("missing and expired sessions never spend quota", async (t) => {
  const log = setup(t, { invalid: true });
  for (const path of ["", "/audio", "/voice"]) {
    status(await call(path, {}, false), 401);
    status(await call(path, {}), 401);
  }
  assert.deepEqual(log.quota, []);
  assert.deepEqual(log.provider, []);
});
for (const [quota, expected] of [
  [false, 429],
  [null, 503],
  ["invalid", 503],
]) {
  test("all APIs stop before provider when quota is " + String(quota), async (t) => {
    const log = setup(t, { quota });
    status(await call("", text), expected);
    status(await call("/audio", audio()), expected);
    status(await call("/voice", voice), expected);
    assert.deepEqual(log.provider, []);
  });
}
test("missing voice RPC cannot spend translation budget", async (t) => {
  const log = setup(t, { missing: true });
  status(await call("/voice", voice), 503);
  assert.deepEqual(
    log.quota.map((row) => row[0]),
    ["puente_consume_voice"],
  );
  assert.deepEqual(log.provider, []);
});
test("oversize and malformed audio, text and voice never reach quota", async (t) => {
  const log = setup(t);
  const broken = wave();
  broken.writeUInt16LE(0, 32);
  status(await call("/audio", audio(broken)), 400);
  status(await call("/audio", audio(Buffer.alloc(2605000))), 413);
  status(await call("", { ...text, source: "字".repeat(30000) }), 413);
  status(await call("/voice", { ...voice, text: "x".repeat(25000) }), 413);
  assert.deepEqual(log.quota, []);
  assert.deepEqual(log.provider, []);
});
test("unexpected integration errors are omitted from responses and console", async (t) => {
  setup(t, { fail: true });
  const messages = [];
  t.mock.method(console, "error", (...args) => messages.push(args));
  const result = await call("", text);
  status(result, 502);
  assert.doesNotMatch(
    JSON.stringify(messages) + (await result.text()),
    /sensitive submitted content|provider-fixture/,
  );
});
test("streaming size limit cancels excess data without a declared length", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(32));
    },
    cancel() {
      cancelled = true;
    },
  });
  const result = await boundedBody(
    new Request("https://example.invalid", { method: "POST", duplex: "half", body }),
    48,
  );
  assert.equal(result, null);
  assert.equal(cancelled, true);
});
test("response policies apply to every app path and retain same-origin microphone", async () => {
  const [rule] = await config.headers();
  assert.equal(rule.source, "/:path*");
  const headers = new Headers(rule.headers.map(({ key, value }) => [key, value]));
  assert.equal(headers.get("Referrer-Policy"), "no-referrer");
  assert.match(headers.get("Permissions-Policy"), /microphone=\(self\)/);
  assert.match(headers.get("Content-Security-Policy"), /frame-ancestors 'self'/);
});

test("transcription cannot be charged as a bilingual conversation", async (t) => {
  const log = setup(t);
  const form = audio();
  form.set("firstLanguage", "en");
  form.set("secondLanguage", "es");
  status(await call("/audio", form), 400);
  assert.deepEqual(log.quota, []);
  assert.deepEqual(log.provider, []);
});

import { aggregate } from "../scripts/usage.mjs";
test("opt-in usage separates capabilities and actors without prompts or credentials", async (t) => {
  setup(t);
  const lines = [];
  t.mock.method(console, "info", (line) => lines.push(line));
  env.PUENTE_USAGE_METRICS = "1";
  t.after(() => delete env.PUENTE_USAGE_METRICS);
  await call("", text);
  await call("/audio", audio());
  await call("/voice", voice);
  await call("", { operation: "live", language: "es" });
  assert.equal(lines.length, 4);
  assert.doesNotMatch(lines.join(" "), /Hola|Hello|fixture|Bearer/);
  const other = { ...JSON.parse(lines[0]), actor: "a".repeat(64), ok: false };
  const rows = await aggregate([
    ...lines,
    JSON.stringify({ message: lines[0] }),
    JSON.stringify(other),
    "junk",
  ]);
  assert.equal(rows.length, 5);
  assert.equal(rows[0].calls, 2);
  assert.equal(rows[0].partialUSD.toFixed(7), "0.0000264");
  assert.equal(rows[1].seconds, 0.1);
  assert.equal(rows[2].partialUSD, null);
  assert.equal(rows[3].unpriced, 1);
  assert.equal(rows[4].failed, 1);
});

import { EventEmitter } from "node:events";
import { models } from "../lib/ai-models.ts";
test("opt-in voice still verifies user and quota before the server-only websocket", async (t) => {
  const log = setup(t);
  cache.clear();
  env.PUENTE_REALTIME_SPEECH = "1";
  t.after(() => {
    delete env.PUENTE_REALTIME_SPEECH;
    speechSocket = undefined;
    cache.clear();
  });
  let sent = false;
  speechSocket = class extends EventEmitter {
    constructor(url, options) {
      super();
      assert.equal(log.auth, 1);
      assert.equal(log.quota[0][0], "puente_consume_voice");
      assert.equal(new URL(url).origin, "wss://api.openai.com");
      assert.ok(!url.includes("fixture"));
      assert.equal(options.headers.Authorization, "Bearer provider-fixture");
      queueMicrotask(() => this.emit("message", JSON.stringify({ type: "session.created" })));
    }
    send(raw) {
      const { response } = JSON.parse(raw);
      assert.equal(response.input[0].content[0].text, "Hola");
      assert.equal(response.audio.output.format.rate, 24000);
      sent = true;
      this.emit(
        "message",
        JSON.stringify({
          type: "response.output_audio.delta",
          delta: wave().subarray(44).toString("base64"),
        }),
      );
      this.emit(
        "message",
        JSON.stringify({
          type: "response.done",
          response: { status: "completed", output: [{ content: [{ transcript: "Hola" }] }] },
        }),
      );
    }
    terminate() {}
  };
  const res = await call("/voice", voice);
  status(res, 200);
  assert.equal(sent, true);
  assert.equal(res.headers.get("content-type"), "audio/wav");
  assert.equal(log.provider.length, 0);
});
