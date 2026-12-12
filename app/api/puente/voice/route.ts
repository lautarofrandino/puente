import { boundedBody } from "../../../../lib/private-api";
import { createClient } from "@supabase/supabase-js";
import { isLanguage } from "../../../../lib/languages";
import { supportedVoices } from "../../../../lib/preferences";
import { CommunicationProvider, ProviderError } from "../../../../lib/communication-provider";
import { providerVoiceCode, type VoiceCode } from "../../../../lib/voice-errors";
import { inspectVoiceWav } from "../../../../lib/voice-wav";

export const maxDuration = 25;

function fail(code: VoiceCode, status: number, diagnostic?: object) {
  if (status >= 429) console.warn("[Puente voice]", code, { status, ...diagnostic });
  return Response.json({ code, ...(diagnostic && { diagnostic }) }, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const key = process.env.OPENAI_API_KEY;
  if (!url || !publishable || !key) return fail("voice_config", 503);
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return fail("voice_session", 401);

  let stage: "auth" | "quota" | "provider" = "auth";
  try {
    const db = createClient(url, publishable, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError && (authError.name === "AuthRetryableFetchError" || (authError.status ?? 0) >= 500)) return fail("voice_auth_unavailable", 503);
    if (!user || authError) return fail("voice_session", 401);
    const input=await boundedBody(request,24000);
    if(!input) return fail("voice_invalid_request",413);
    const raw=await input.text();
    if (raw.length > 8000) return fail("voice_invalid_request", 413);
    const body = (() => { try { return JSON.parse(raw); } catch { return null; } })();
    const language: unknown = body?.language;
    const text: unknown = body?.text;
    const voice = body?.voice ?? "coral";
    if (!isLanguage(language) || typeof text !== "string" || !text.trim() || text.length > 1200 ||
        !supportedVoices.some((allowed) => allowed === voice)) return fail("voice_invalid_request", 400);

    stage = "quota";
    const rpc = "puente_consume_voice";
    const quota = await db.rpc(rpc);
    const dbCode = typeof quota.error?.code === "string" && /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(quota.error.code)
      ? quota.error.code : undefined;
    const diagnostic = { rpc, dbStatus: quota.status, ...(dbCode && { dbCode }) };
    if (dbCode === "PGRST202" || dbCode === "42883") return fail("voice_quota_migration", 503, diagnostic);
    if (quota.error || typeof quota.data !== "boolean") return fail("voice_quota_unavailable", 503, diagnostic);
    if (!quota.data) return fail("voice_quota_exhausted", 429);

    stage = "provider";
    const provider = new CommunicationProvider(key, user.id, "speech");
    const started = performance.now();
    const result = await provider.speech(text.trim(), language,
      AbortSignal.any([request.signal, AbortSignal.timeout(18_000)]), voice);
    const headersMs = Math.round(performance.now() - started);
    const bytes = await result.arrayBuffer();
    const wave = inspectVoiceWav(bytes);
    if (!wave || wave.peak <= 128) return fail("voice_invalid_audio", 502);
    return new Response(bytes, {
      headers: { "Content-Type": "audio/wav", "Cache-Control": "private, no-store",
        "Server-Timing": `speech_headers;dur=${headersMs}` },
    });
  } catch (error) {
    if (stage !== "provider") return fail(stage === "auth" ? "voice_auth_unavailable" : "voice_quota_unavailable", 503);
    if (error instanceof ProviderError) {
      const diagnostic = error.diagnostic;
      return fail(providerVoiceCode(diagnostic.status, diagnostic.code, diagnostic.param), diagnostic.status === 429 ? 429 : 502, diagnostic);
    }
    if (request.signal.aborted || (error instanceof DOMException && error.name === "TimeoutError")) return fail("voice_provider_timeout", 504);
    return fail("voice_provider_network", 502);
  }
}
