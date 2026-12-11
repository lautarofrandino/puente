const metadata = (value: unknown) =>
  typeof value === "string" && /^[\w.\[\]-]{1,100}$/.test(value) &&
    !/^(?:sk-|ek_|sb_)/i.test(value) ? value : undefined;

export async function openAIError(response: Response, operation: string) {
  const payload = await response.json().catch(() => null);
  const diagnostic = {
    status: response.status,
    type: metadata(payload?.error?.type),
    code: metadata(payload?.error?.code),
    param: metadata(payload?.error?.param),
    requestId: metadata(response.headers.get("x-request-id")),
  };
  // Provider messages can echo the key, submitted fields, or other sensitive values.
  console.warn("[Puente OpenAI]", operation, diagnostic);
  return diagnostic;
}
