import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const stage = new URL("../app/remote-call-stage.tsx", import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(stage, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
});
const load = createRequire(stage);
const component = {};
new Function("exports", "require", outputText)(component, name => load(name === "../lib/languages" ? name + ".ts" : name));
const render = (peer, state = {}) => renderToStaticMarkup(createElement(component.default, {
  self: { name: "Lautaro", language: "es", muted: true }, peer, connected: true, presenceReady: true,
  voiceState: "idle", autoplay: false, captions: true, t: (_, es) => es, ...state,
}));

test("Spanish waiting state has no invented guest or microphone activity", () => {
  const html = render(undefined);
  assert.match(html, /Esperando a la otra persona/);
  assert.match(html, /Audio manual/);
  assert.doesNotMatch(html, /Guest|Invitado|data-speaking="true"/);
});

test("Spanish room renders the actual peer, language and microphone state", () => {
  const html = render({ name: "Alex", language: "en", source: "es", speaking: true, muted: false });
  assert.match(html, /Alex/);
  assert.match(html, /inglés/);
  assert.match(html, /Hablando/);
  assert.equal(html.match(/data-speaking="true"/g)?.length, 1);
  assert.doesNotMatch(html, /English|Guest|Speaking/);
});

test("an interruption keeps the last name but never an old speaking signal", () => {
  const peer = {name:"Alex", speaking:true, language:"en"};
  for (const [state,label] of [
    [{connected:false}, "Reconectando"],
    [{presenceReady:false}, "Reconectando"],
    [{peerAway:true}, "Reconectando"],
    [{peerAway:true, peerGone:true}, "Sin conexión"],
    [{disconnected:true}, "Sin conexión"],
  ]) {
    const html = render(peer,state);
    assert.ok(html.includes(label));
    assert.match(html, /Alex/);
    assert.doesNotMatch(html,/data-speaking="true"|Hablando|Conectados|Reconnecting|Guest/);
  }
  assert.match(render(peer), /Conectados/);
});
