import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { isLanguage, languages } from "../../../../lib/languages";
import { openAIError } from "../../../../lib/openai-diagnostics";

const json = Response.json;
export const maxDuration = 20;

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const key = process.env.OPENAI_API_KEY;
  if (!url || !publishable || !key) return json({ error: "Voice configuration is unavailable." }, { status: 503 });
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return json({ error: "A valid session is required." }, { status: 401 });

  try {
    const db = createClient(url, publishable, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return json({ error: "Your session expired." }, { status: 401 });
    const raw = await request.text();
    if (raw.length > 8000) return json({ error: "Text is too large." }, { status: 413 });
    const body = (() => { try { return JSON.parse(raw); } catch { return null; } })();
    const language: unknown = body?.language;
    if (!isLanguage(language) || typeof body?.text !== "string" ||
        !body.text.trim() || body.text.length > 1200) {
      return json({ error: "Invalid voice request." }, { status: 400 });
    }

    // Voice shares the existing translation quota, including for anonymous guests.
    const { data: allowed, error } = await db.rpc("puente_consume_ai", { p_operation: "translate" });
    if (error) return json({ error: "Voice quota unavailable." }, { status: 503 });
    if (!allowed) return json({ error: "Voice quota reached." }, { status: 429 });

    const result = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": createHash("sha256").update(user.id).digest("hex"),
      },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts", voice: "coral", response_format: "mp3", input: body.text.trim(),
        instructions: `Read the supplied text naturally in ${languages[language]}.`,
      }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]),
    });
    if (!result.ok) {
      await openAIError(result, "voice.speech");
      return json({ error: "Speech synthesis is unavailable." }, { status: 502 });
    }
    return new Response(result.body, {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store" },
    });
  } catch {
    return json({ error: "Could not synthesize voice." }, { status: 502 });
  }
}
