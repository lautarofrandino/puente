import { test } from "node:test";
import assert from "node:assert/strict";
import { interfaceLocaleFromRequest } from "../lib/interface-locale.ts";

test("uses the persisted interface language before the browser language", () => {
  assert.equal(interfaceLocaleFromRequest("es", "en-US,es;q=0.8"), "es");
  assert.equal(interfaceLocaleFromRequest("en", "es-AR"), "en");
});

test("negotiates only supported interface languages with the browser weights", () => {
  assert.equal(interfaceLocaleFromRequest(undefined, "fr-FR,es-AR;q=0.9,en-US;q=0.8"), "es");
  assert.equal(interfaceLocaleFromRequest(undefined, "es;q=0.1,en;q=0.9"), "en");
  assert.equal(interfaceLocaleFromRequest(undefined, "fr-FR,es;q=0"), "en");
});
