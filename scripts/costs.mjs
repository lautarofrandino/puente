import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// USD per minute or million tokens. Sources and exclusions in docs/RELEASE.md.
const prices = {
  liveMinutes: 0.034,
  transcribeMinutes: 0.0045,
  textInput: 0.4 / 1e6,
  cachedInput: 0.1 / 1e6,
  textOutput: 1.6 / 1e6,
  voiceInput: 0.6 / 1e6,
  voiceOutput: 12 / 1e6,
};
const shutdown = { "gpt-4o-mini-tts": "2027-01-06", "gpt-4.1-mini": "2027-01-14" };
export function estimate(usage) {
  let total = 0;
  for (const [unit, count] of Object.entries(usage)) {
    if (!Object.hasOwn(prices, unit) || !Number.isFinite(count) || count < 0)
      throw Error("Invalid usage unit or quantity");
    total += prices[unit] * count;
  }
  return total;
}
export function checkModels(today = new Date().toISOString().slice(0, 10)) {
  const provider = readFileSync(new URL("../lib/communication-provider.ts", import.meta.url), "utf8");
  for (const [model, date] of Object.entries(shutdown)) {
    if (!provider.includes('"' + model + '"')) continue;
    if (today >= date)
      throw Error(model + " reached announced shutdown " + date + ". Review provider before release.");
    console.warn("Review before " + date + ": " + model);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkModels();
  const args = process.argv.slice(2);
  const scenarios = args.length
    ? [
        Object.fromEntries(
          args.map((arg) => {
            const pair = arg.split("=");
            if (pair.length !== 2 || !pair[1].trim()) throw Error("Expected unit=quantity");
            return [pair[0], Number(pair[1])];
          }),
        ),
      ]
    : [30, 60, 120, 180].map((liveMinutes) => ({ liveMinutes }));
  for (const example of scenarios) console.log(example, "USD", estimate(example).toFixed(5));
  console.log(
    "Partial estimate only. Excludes optional live transcription, infrastructure and unlisted usage.",
  );
}
