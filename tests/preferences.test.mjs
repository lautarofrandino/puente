import assert from "node:assert/strict";
import { test } from "node:test";
import { accountPreferences, defaultPreferences, normalizePreferences, preferenceKey, readPreferences, supportedVoices } from "../lib/preferences.ts";

test("detects browser languages and restores local preferences on reload", () => {
  const storage = new Map();
  assert.equal(readPreferences({ getItem: (key) => storage.get(key) ?? null }, ["es-AR"]).locale, "es");
  assert.equal(readPreferences({ getItem: (key) => storage.get(key) ?? null }, ["pt-BR", "en-US"]).language, "pt");
  storage.set(preferenceKey, JSON.stringify({ language: "ja", autoplay: true, translatedVolume: 0, microphoneId: "input" }));
  const restored = readPreferences({ getItem: (key) => storage.get(key) ?? null }, ["es-AR"]);
  assert.equal(restored.language, "ja");
  assert.equal(restored.translatedVolume, 0);
  assert.equal(restored.autoplay, true);
  assert.equal(restored.microphoneId, "input");
});

test("ignores corrupt preferences and validates supported voices, source and bounds", () => {
  const storage = new Map([[preferenceKey, "{"], ["puente-translation-language", "de"]]);
  assert.equal(readPreferences({ getItem: (key) => storage.get(key) ?? null }, ["es-AR"]).language, "de");
  const value = normalizePreferences({ voice: "openai:unknown", source: "bad", rate: 4, originalVolume: -1 });
  assert.equal(value.voice, defaultPreferences.voice);
  assert.equal(value.source, "auto");
  assert.equal(value.rate, 1.4);
  assert.equal(value.originalVolume, 0);
  for (const voice of supportedVoices) {
    assert.equal(normalizePreferences({ voice: `openai:${voice}` }).voice, `openai:${voice}`);
  }
});

test("excludes browser-specific audio identifiers from account writes", () => {
  const shared = accountPreferences({ ...defaultPreferences, microphoneId: "input", outputId: "output", captions: false });
  assert.equal(shared.captions, false);
  assert.equal("microphoneId" in shared, false);
  assert.equal("outputId" in shared, false);
});
