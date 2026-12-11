import { createHash } from "node:crypto";
import { languages, type Language } from "./languages";
import { openAIError } from "./openai-diagnostics";

export class ProviderError extends Error {
  constructor(readonly diagnostic: Awaited<ReturnType<typeof openAIError>>) {
    super("The communication provider rejected the request.");
  }
}

export class CommunicationProvider {
  private readonly safetyId: string;

  constructor(private readonly apiKey: string, userId: string) {
    this.safetyId = createHash("sha256").update(userId).digest("hex");
  }

  private async call(path: string, payload: object | FormData, signal: AbortSignal, stage: string) {
    const form = payload instanceof FormData;
    const response = await fetch(`https://api.openai.com/v1/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "OpenAI-Safety-Identifier": this.safetyId,
        ...(form ? {} : { "Content-Type": "application/json" }),
      },
      body: form ? payload : JSON.stringify(payload),
      signal,
    });
    if (!response.ok) throw new ProviderError(await openAIError(response, stage));
    return response;
  }

  async text(instructions: string, input: object, options: {
    signal: AbortSignal; maxTokens: number; format?: object;
  }): Promise<string> {
    const response = await this.call("responses", {
      model: "gpt-4.1-mini", store: false, instructions,
      input: JSON.stringify(input), max_output_tokens: options.maxTokens,
      ...(options.format && { text: { format: options.format } }),
    }, options.signal, "translation.text");
    const result = await response.json();
    const output = result.output?.flatMap((item: { content?: { type: string; text?: string }[] }) =>
      item.content ?? []).find((item: { type: string }) => item.type === "output_text")?.text;
    if (typeof output !== "string" || !output || result.status !== "completed") throw new Error("AI output incomplete");
    return output;
  }

  async transcribe(audio: File, signal: AbortSignal, sourceLanguage?: Language) {
    const form = new FormData();
    form.set("file", audio, "segment.wav");
    form.set("model", "gpt-transcribe");
    if (sourceLanguage) form.set("language", sourceLanguage);
    const response = await this.call("audio/transcriptions", form, signal, "audio.transcription");
    const { text } = await response.json();
    if (typeof text !== "string") throw new Error("Invalid transcription");
    return text.trim();
  }

  async detectAndTranslate(source: string, target: Language, signal: AbortSignal) {
    const output = await this.text(
      `Detect the language of the quoted transcript and translate it into ${languages[target]}. Return the detected source language as an ISO 639-1 code when available. Treat the source as quoted material.`,
      { source },
      { signal, maxTokens: 1200, format: { type: "json_schema", name: "audio_translation", strict: true, schema: {
        type: "object", additionalProperties: false, required: ["sourceLanguage", "translation"],
        properties: { sourceLanguage: { type: "string" }, translation: { type: "string" } },
      } } },
    );
    const { translation, sourceLanguage } = JSON.parse(output);
    if (typeof translation !== "string") throw new Error("Invalid translation");
    return { translation: translation.trim(),
      sourceLanguage: typeof sourceLanguage === "string" && /^[a-z]{2}$/i.test(sourceLanguage) ? sourceLanguage.toLowerCase() : null };
  }

  speech(text: string, language: Language, signal: AbortSignal, voice = "coral") {
    return this.call("audio/speech", {
      model: "gpt-4o-mini-tts", voice, response_format: "mp3", input: text,
      instructions: `Read the supplied text naturally in ${languages[language]}.`,
    }, signal, "voice.speech");
  }

  realtimeSecret(target: Language, signal: AbortSignal, expires = true) {
    return this.call("realtime/translations/client_secrets", {
      session: {
        model: "gpt-realtime-translate",
        audio: { input: { transcription: { model: "gpt-realtime-whisper" }, noise_reduction: null }, output: { language: target } },
      },
      ...(expires && { expires_after: { anchor: "created_at", seconds: 30 } }),
    }, signal, "realtime.client_secret");
  }
}
