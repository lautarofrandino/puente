import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate, checkModels } from "../scripts/costs.mjs";

test("duration and token estimates are additive without rounding per call", () => {
  assert.equal(estimate({ liveMinutes: 180 }), 6.12);
  assert.equal(estimate({ transcribeMinutes: 60 }).toFixed(2), "0.27");
  assert.equal(
    estimate({
      textInput: 1000000,
      cachedInput: 1000000,
      textOutput: 1000000,
      voiceInput: 1000000,
      voiceOutput: 1000000,
    }).toFixed(2),
    "14.70",
  );
});
test("unrecognized and negative usage cannot produce a misleading estimate", () => {
  for (const input of [{ seconds: 1 }, { liveMinutes: -1 }, { voiceInput: NaN }])
    assert.throws(() => estimate(input));
});
test("the announced shutdown of a configured model prevents a green release check", (t) => {
  const warnings = [];
  t.mock.method(console, "warn", (message) => warnings.push(message));
  checkModels("2026-12-12");
  assert.equal(warnings.length, 2);
  assert.throws(() => checkModels("2027-01-06"), /gpt-4o-mini-tts/);
});
