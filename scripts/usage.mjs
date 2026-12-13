import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { models, features, speechModels } from "../lib/ai-models.ts";
import { estimate } from "./costs.mjs";

export async function aggregate(lines) {
  const groups = new Map();
  for await (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
      if (typeof e?.message === "string") e = JSON.parse(e.message);
    } catch {
      continue;
    }
    if (
      e?.event !== "puente.usage.v1" ||
      typeof e.actor !== "string" ||
      !/^[a-f0-9]{64}$/.test(e.actor) ||
      typeof e.ok !== "boolean" ||
      typeof e.feature !== "string" ||
      !Object.hasOwn(features, e.feature) ||
      typeof e.capability !== "string" ||
      !Object.hasOwn(models, e.capability) ||
      (e.capability==="speech" ? !Object.values(speechModels).some(entry=>entry.model===e.model) : models[e.capability].model !== e.model)
    )
      continue;
    const { actor, feature, capability, model } = e;
    const key = [actor, feature, capability, model].join("/");
    const row = groups.get(key) ?? {
      actor,
      feature,
      capability,
      model,
      calls: 0,
      failed: 0,
      unpriced: 0,
      seconds: 0,
      input: 0,
      cached: 0,
      output: 0,
      partialUSD: null,
    };
    groups.set(key, row);
    row.calls++;
    if (!e.ok) row.failed++;
    let cost;
    if (
      e.ok &&
      capability === "transcription" &&
      Number.isFinite(e.seconds) &&
      e.seconds > 0 &&
      e.seconds <= 11
    ) {
      row.seconds += e.seconds;
      cost = estimate({ transcribeMinutes: e.seconds / 60 });
    } else if (
      e.ok &&
      "reasoning" in models[capability] &&
      [e.input, e.cached, e.output].every((n) => Number.isSafeInteger(n) && n >= 0) &&
      e.cached <= e.input
    ) {
      row.input += e.input;
      row.cached += e.cached;
      row.output += e.output;
      cost = estimate({ textInput: e.input - e.cached, cachedInput: e.cached, textOutput: e.output });
    }
    if (cost === undefined) row.unpriced++;
    else row.partialUSD = (row.partialUSD ?? 0) + cost;
  }
  return [...groups.values()];
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = await aggregate(createInterface({ input: process.stdin }));
  if (!rows.length) {
    console.error("No matching usage records");
    process.exitCode = 1;
  }
  for (const row of rows) console.log(JSON.stringify(row));
}
