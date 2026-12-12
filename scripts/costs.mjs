import {models,prices} from "../lib/ai-models.ts";
import { pathToFileURL } from "node:url";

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
  for (const {model,shutdown:date} of new Set(Object.values(models))) {
    if (!date) continue;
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
