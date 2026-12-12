import { boundedBody, privateJson as json } from "../../../../lib/private-api";
import { createClient } from "@supabase/supabase-js";
import { isLanguage } from "../../../../lib/languages";
import { CommunicationProvider, ProviderError } from "../../../../lib/communication-provider";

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
    const input=await boundedBody(request,maxBytes+4096);
    if(!input) return json({error:"Audio segment is too large."},{status:413});
    const form = await input.formData().catch(() => null);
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
        header.getUint32(4,true)!==audio.size-8 || header.getUint32(28,true)!==rate*2 ||
        header.getUint16(32,true)!==2 || bytes%2!==0 ||
        rate < 8000 || rate > 96000 || bytes !== audio.size - 44 || bytes / (rate * 2) > 11) {
      return json({ error: "Expected a short mono PCM WAV segment." }, { status: 400 });
    }

    const first = form?.get("firstLanguage");
    const second = form?.get("secondLanguage");
    const pair: [typeof language, typeof language] | undefined = isLanguage(first) && isLanguage(second) ? [first, second] : undefined;
    const firstTarget = form?.get("firstTarget");
    const secondTarget = form?.get("secondTarget");
    const targets: typeof pair = isLanguage(firstTarget) && isLanguage(secondTarget) ? [firstTarget, secondTarget] : pair;
    const selected = form?.get("speaker");
    const speaker = selected === "0" ? 0 : selected === "1" ? 1 : undefined;
    const purpose=form?.get("purpose")??"translate";
    if ((purpose!=="translate" && purpose!=="transcribe") || (purpose==="transcribe" && pair) ||
        ((first!==null || second!==null) && !pair))
      return json({error:"Invalid audio operation."},{status:400});
    const { data: allowed, error } = await db.rpc("puente_consume_ai", { p_operation: pair ? "conversation_audio" : "translate" });
    if (error || typeof allowed!=="boolean") return json({error:"Usage check unavailable."},{status:503});
    if (!allowed) return json({ error: "Audio translation rate limit reached." }, { status: 429 });

    const provider = new CommunicationProvider(key, user.id, pair ? "conversation_audio" : purpose === "transcribe" ? "transcribe" : "audio");
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(48_000)]);
    const started = performance.now();
    const context = form?.get("context");
    const sourceOverride = form?.get("sourceLanguage");
    const source = await provider.transcribe(audio, signal, isLanguage(sourceOverride) ? sourceOverride : undefined, bytes / (rate * 2));
    const transcribedMs = Math.round(performance.now() - started);
    const translated = source && purpose !== "transcribe"
      ? pair && targets ? await provider.routeBilingual(source, pair, targets, signal, speaker) : await provider.detectAndTranslate(source, language, signal, typeof context==="string" ? context.slice(-400) : undefined)
      : { translation: "", sourceLanguage: null };
    const translatedMs = Math.max(0, Math.round(performance.now() - started) - transcribedMs);
    return json({ source, ...translated }, { headers: {
      "Cache-Control": "no-store",
      "Server-Timing": `transcription;dur=${transcribedMs}, translation;dur=${translatedMs}`,
    } });
  } catch (error) {
    if (error instanceof ProviderError) return json({ error: "Audio provider rejected the segment.", diagnostic: error.diagnostic }, { status: 502 });
    console.warn("[Puente OpenAI] audio segment failed before a usable response");
    return json({ error: "Could not process the audio segment." }, { status: 502 });
  }
}
