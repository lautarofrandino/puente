import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { isLanguage, languages } from "../../../../lib/languages";
import { openAIError } from "../../../../lib/openai-diagnostics";

const json = Response.json;
const maxBytes = 2_600_000;
export const maxDuration = 60;

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const key = process.env.OPENAI_API_KEY;
  if (!url || !publishableKey || !key) return json({ error: "AI configuration is unavailable." }, { status: 503 });
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return json({ error: "A valid session is required." }, { status: 401 });
  if (Number(request.headers.get("content-length")) > maxBytes + 4096) {
    return json({ error: "Audio segment is too large." }, { status: 413 });
  }

  try {
    const db = createClient(url, publishableKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return json({ error: "Your session expired." }, { status: 401 });
    const form = await request.formData().catch(() => null);
    const language = form?.get("language");
    const audio = form?.get("audio");
    if (!isLanguage(language) || !(audio instanceof File) || audio.type !== "audio/wav" ||
        audio.size <= 44 || audio.size > maxBytes) {
      return json({ error: "Invalid audio segment." }, { status: 400 });
    }

    const header = new DataView(await audio.slice(0, 44).arrayBuffer());
    const rate = header.getUint32(24, true);
    const bytes = header.getUint32(40, true);
    if (header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57415645 ||
        header.getUint32(12) !== 0x666d7420 || header.getUint32(16, true) !== 16 ||
        header.getUint16(20, true) !== 1 || header.getUint16(22, true) !== 1 ||
        header.getUint16(34, true) !== 16 || header.getUint32(36) !== 0x64617461 ||
        rate < 8000 || rate > 96000 || bytes !== audio.size - 44 || bytes / (rate * 2) > 11) {
      return json({ error: "Expected a short mono PCM WAV segment." }, { status: 400 });
    }

    const { data: allowed, error } = await db.rpc("puente_consume_ai", { p_operation: "translate" });
    if (error) throw new Error("Quota lookup failed");
    if (!allowed) return json({ error: "Audio translation rate limit reached." }, { status: 429 });

    const headers = {
      Authorization: `Bearer ${key}`,
      "OpenAI-Safety-Identifier": createHash("sha256").update(user.id).digest("hex"),
    };
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(48_000)]);
    const upload = new FormData();
    upload.set("file", audio, "segment.wav");
    upload.set("model", "gpt-transcribe");
    const transcribed = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", headers, body: upload, signal,
    });
    if (!transcribed.ok) {
      await openAIError(transcribed, "audio.transcription");
      return json({ error: "Audio transcription failed." }, { status: 502 });
    }
    const { text } = await transcribed.json();
    if (typeof text !== "string") throw new Error("Invalid transcription");
    const source = text.trim();
    if (!source || form?.get("purpose") === "transcribe") {
      return json({ source, translation: "" }, { headers: { "Cache-Control": "no-store" } });
    }

    const translated = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4.1-mini", store: false, max_output_tokens: 1200,
        instructions: `Detect the language of the quoted audio transcript and translate it into ${languages[language]}. Return the detected source language as an ISO 639-1 code when available and the translation.`,
        text: { format: { type: "json_schema", name: "audio_translation", strict: true, schema: {
          type: "object", additionalProperties: false, required: ["sourceLanguage", "translation"],
          properties: { sourceLanguage: { type: "string" }, translation: { type: "string" } },
        } } },
        input: JSON.stringify({ source }),
      }),
      signal,
    });
    if (!translated.ok) {
      await openAIError(translated, "audio.translation");
      return json({ error: "Segment translation failed." }, { status: 502 });
    }
    const result = await translated.json();
    const output = result.output?.flatMap((item: { content?: { type: string; text?: string }[] }) =>
      item.content ?? []).find((item: { type: string }) => item.type === "output_text")?.text;
    if (result.status !== "completed" || typeof output !== "string") throw new Error("Invalid translation");
    const { translation, sourceLanguage } = JSON.parse(output);
    if (typeof translation !== "string") throw new Error("Invalid translation");
    return json({ source, translation: translation.trim(),
      sourceLanguage: typeof sourceLanguage === "string" && /^[a-z]{2}$/i.test(sourceLanguage) ? sourceLanguage : null }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.warn("[Puente OpenAI] audio segment failed before a usable response");
    return json({ error: "Could not process the audio segment." }, { status: 502 });
  }
}
