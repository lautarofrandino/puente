// Manual, billable provider check. Never run as part of check:release.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { realtimeSpeech } from "../lib/realtime-speech.ts";
import { speechModels } from "../lib/ai-models.ts";

if (process.argv[2] !== "--live" || !process.env.OPENAI_API_KEY) {
  console.error("Supply --live and OPENAI_API_KEY for two billable samples.");
  process.exit(1);
}
const WS = createRequire(import.meta.url)("next/dist/compiled/ws");
const model = speechModels.realtime.model;
const headers = {
  Authorization: "Bearer " + process.env.OPENAI_API_KEY,
  "OpenAI-Safety-Identifier": createHash("sha256").update("puente-speech-qa").digest("hex"),
};
for (const [language, phrase] of [
  ["Spanish", "Hola, ¿nos reunimos mañana a las tres en San Francisco?"],
  ["English", "Hello, can we meet tomorrow at three in San Francisco?"],
]) {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const metrics = { model, language, firstAudioMs: null, usage: null };
  class MeasuredSocket extends WS {
    constructor(...args) {
      super(...args);
      this.on("error", e => { metrics.error = e.code ?? "WebSocket"; });
      this.on("message", raw => {
        let event;
        try { event = JSON.parse(String(raw)); } catch { return; }
        if (event.type === "response.output_audio.delta") metrics.firstAudioMs ??= elapsed();
        if (event.type === "response.done") metrics.usage = event.response?.usage ?? null;
        if (event.type === "error") metrics.error = event.error?.code ?? "provider";
      });
    }
  }
  try {
    const response = await realtimeSpeech(model, headers, phrase, language, "coral", AbortSignal.timeout(20000), MeasuredSocket);
    const wav = Buffer.from(await response.arrayBuffer());
    metrics.readyMs = elapsed();
    metrics.seconds = (wav.length - 44) / 48000;
    let peak = 0, clipped = 0;
    for (let i = 44; i < wav.length; i += 2) {
      const sample = Math.abs(wav.readInt16LE(i));
      peak = Math.max(peak, sample);
      if (sample >= 32767) clipped++;
    }
    metrics.peak = peak;
    metrics.clippedSamples = clipped;
    const path = join(await mkdtemp(join(tmpdir(), "puente-speech-")), language + ".wav");
    await writeFile(path, wav, { mode: 0o600 });
    console.log(metrics, phrase, path);
    if (!peak || !metrics.usage) process.exitCode = 1;
  } catch (e) {
    console.error(metrics, e.name);
    process.exitCode = 1;
    break;
  }
}
