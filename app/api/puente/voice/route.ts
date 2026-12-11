import { createClient } from "@supabase/supabase-js";
import { isLanguage } from "../../../../lib/languages";
import { CommunicationProvider, ProviderError } from "../../../../lib/communication-provider";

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

    const voice = typeof body.voice === "string" && ["coral", "alloy", "marin", "cedar"].includes(body.voice) ? body.voice : "coral";
    const provider = new CommunicationProvider(key, user.id);
    const started = performance.now();
    const result = await provider.speech(body.text.trim(), language,
      AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]), voice);
    return new Response(result.body, {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store",
        "Server-Timing": `speech_headers;dur=${Math.round(performance.now() - started)}` },
    });
  } catch (error) {
    return json({ error: "Could not synthesize voice.", ...(error instanceof ProviderError && { diagnostic: error.diagnostic }) }, { status: 502 });
  }
}
