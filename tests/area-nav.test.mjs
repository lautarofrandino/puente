import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const file = new URL("../app/area-nav.tsx", import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ES2022,
  },
});
const component = {};
new Function("exports", "require", outputText)(component, createRequire(file));
const render = (view, disabled = false, es = true) =>
  renderToStaticMarkup(
    createElement(component.default, { view, disabled, t: (en, spanish) => (es ? spanish : en) }),
  );

test("area navigation preserves Home and identifies one current area in both languages", () => {
  assert.equal(render("home"), "");
  for (const area of ["live", "connect", "build", "memory"]) {
    const html = render(area);
    assert.equal(html.match(/aria-current="page"/g)?.length, 1);
    for (const label of ["Conectar", "Explorar", "Construir", "Memoria"]) assert.ok(html.includes(label));
  }
  assert.match(render("settings", false, false), /Main areas/);
  assert.doesNotMatch(render("settings"), /aria-current/);
});
test("recording lock blocks all four shortcuts", () => {
  assert.equal(render("connect", true).match(/ disabled=""/g)?.length, 4);
  assert.doesNotMatch(render("build"), / disabled=/);
});
