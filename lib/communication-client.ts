import type { Language } from "./languages";

export type TokenProvider = () => Promise<string | undefined>;
export type Timings = Record<string, number>;

export class CommunicationError extends Error {
  readonly status: number;
  readonly diagnostic?: unknown;
  readonly code?: string;

  constructor(message: string, status: number, diagnostic?: unknown, code?: string) {
    super(message);
    this.status = status;
    this.diagnostic = diagnostic;
    this.code = code;
  }
}

export function readTimings(header: string | null): Timings {
  const result: Timings = {};
  for (const entry of header?.split(",") ?? []) {
    const match = entry.trim().match(/^(transcription|translation|speech_headers);dur=([0-9]+(?:\.[0-9]+)?)$/);
    if (match) result[match[1]] = Number(match[2]);
  }
  return result;
}

export async function communicationRequest(
  path: "" | "/audio" | "/voice", payload: object | FormData, token: TokenProvider, signal?: AbortSignal,
) {
  const access = await token();
  if (!access) throw new CommunicationError("A valid session is required.", 401);
  signal?.throwIfAborted();
  const form = payload instanceof FormData;
  const response = await fetch(`/api/puente${path}`, {
    method: "POST", signal,
    headers: { Authorization: `Bearer ${access}`, ...(form ? {} : { "Content-Type": "application/json" }) },
    body: form ? payload : JSON.stringify(payload),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new CommunicationError(typeof error?.error === "string" ? error.error : "Communication failed.",
      response.status, error?.diagnostic, typeof error?.code === "string" ? error.code : undefined);
  }
  return response;
}

export async function retryAudioRequest<T>(attempt: () => Promise<T>, signal: AbortSignal, delay = 350, onRetry?: () => void): Promise<T> {
  signal.throwIfAborted();
  try { return await attempt(); }
  catch (error) {
    signal.throwIfAborted();
    // The audio endpoint wraps upstream rejections as 502. Each retry spends quota.
    if (error instanceof CommunicationError && error.diagnostic && typeof error.diagnostic === "object"
      && "status" in error.diagnostic) {
      const status = error.diagnostic.status;
      if (typeof status === "number" && status >= 400 && status < 500 && status !== 408) throw error;
    }
    if (!(error instanceof TypeError) &&
      !(error instanceof CommunicationError && [502, 503, 504].includes(error.status))) throw error;
    onRetry?.();
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        signal.removeEventListener("abort", cancel);
        resolve();
      }, delay);
      function cancel() {
        clearTimeout(timeout);
        reject(signal.reason);
      }
      signal.addEventListener("abort", cancel, { once: true });
    });
    signal.throwIfAborted();
    return attempt();
  }
}

export async function audioSegment(audio: Blob, language: Language, token: TokenProvider, signal: AbortSignal,
  purpose: "transcribe" | "translate" = "translate", sourceLanguage?: Language,
  conversation?: { languages: [Language, Language]; targets: [Language, Language]; speaker?: 0 | 1 }, onRetry?: () => void, context?: string) {
  const started = performance.now();
  const form = new FormData();
  form.set("audio", audio, "segment.wav");
  form.set("language", language);
  form.set("purpose", purpose);
  if (conversation) {
    form.set("firstLanguage", conversation.languages[0]);
    form.set("secondLanguage", conversation.languages[1]);
    form.set("firstTarget", conversation.targets[0]);
    form.set("secondTarget", conversation.targets[1]);
    if (conversation.speaker !== undefined) form.set("speaker", String(conversation.speaker));
  }
  if (context) form.set("context",context.slice(-400));
  if (sourceLanguage) form.set("sourceLanguage", sourceLanguage);
  const response = await retryAudioRequest(() => communicationRequest("/audio", form, token, signal), signal, 350, onRetry);
  const result = await response.json() as { source: string; translation: string; sourceLanguage?: string | null; speaker?: 0 | 1 | null };
  return { ...result, timings: { ...readTimings(response.headers.get("Server-Timing")), segmentRoundTrip: performance.now() - started } };
}
