// Use Next's compiled request handler without opening a port. No authentication or live traffic.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Socket } from "node:net";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkModels } from "./costs.mjs";
process.env.NODE_ENV = "production";
const require = createRequire(import.meta.url);
const { createRequestResponseMocks } = require("next/dist/server/lib/mock-request");
const next = require("next");
let outbound = 0;
globalThis.fetch = async () => {
  outbound++;
  throw Error("External requests are disabled in this check");
};
const app = next({ dev: false, dir: process.cwd(), hostname: "localhost", port: 3000 });
await app.prepare();
try {
  const handle = app.getRequestHandler();
  async function visit(url, expected, locale = "es") {
    const api = url.startsWith("/api/");
    const { req, res } = createRequestResponseMocks({
      url,
      socket: new Socket(),
      headers: { host: "localhost", "accept-language": locale },
      method: api ? "POST" : "GET",
    });
    await handle(req, res);
    assert.equal(res.statusCode, expected, url);
    assert.equal(res.getHeader("referrer-policy"), "no-referrer", url);
    assert.match(String(res.getHeader("content-security-policy")), /frame-ancestors 'self'/);
    assert.match(String(res.getHeader("cache-control")), /no-store/);
    const body = Buffer.concat(res.buffers).toString();
    if (expected === 200) {
      assert.ok(body.includes('lang="' + locale + '"'), url);
      assert.ok(body.includes("PUENTE"), url);
      if (url === "/privacy" || url === "/terms") {
        const titles = locale === "es" ? ["Aviso de privacidad", "Condiciones del servicio"] : ["Privacy notice", "Terms of service"];
        assert.ok(body.includes("<h1>" + titles[Number(url === "/terms")] + "</h1>"), url);
        assert.ok(body.includes('href="/"') && body.includes(url === "/privacy" ? 'href="/terms"' : 'href="/privacy"'));
        assert.ok(!body.includes(locale === "es" ? "Áreas principales" : "Main areas"));
      } else if (url !== "/") assert.ok(body.includes(locale === "es" ? "Áreas principales" : "Main areas"), url);
    }
    console.log("PASS", locale, url, res.statusCode);
  }
  for (const locale of ["es", "en"]) {
    for (const path of [
      "/",
      "/connect",
      "/explore",
      "/learn",
      "/build",
      "/memory",
      "/assistant",
      "/settings",
      "/privacy",
      "/terms",
    ])
      await visit(path, 200, locale);
  }
  for (const path of ["/diagnostics", "/unknown"]) await visit(path, 404);
  for (const path of ["/api/puente", "/api/puente/audio", "/api/puente/voice"]) await visit(path, 401);
  assert.equal(outbound, 0);
  const secrets = [process.env.OPENAI_API_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY].filter(
    (s) => s && s.length >= 12,
  );
  for (const file of readdirSync(".next/static", { recursive: true })) {
    if (!/\.(?:js|map|css)$/.test(file)) continue;
    const asset = readFileSync(join(".next/static", file), "utf8");
    if (secrets.some((value) => asset.includes(value)) || /\b(?:sk-|sb_secret_)[\w-]{24,}/.test(asset))
      throw Error("Possible server credential in client bundle");
  }
  console.log("PASS static asset scan");
  checkModels();
} finally {
  await app.close();
}
