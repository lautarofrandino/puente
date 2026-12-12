export function realtimeTranscriptEvents(capacity = 512) {
  const seen = new Set<string>();
  return (event: unknown) => {
    if (!event || typeof event !== "object") return null;
    const { type, event_id, delta, elapsed_ms } = event as Record<string, unknown>;
    const side = type === "session.input_transcript.delta" ? "source"
      : type === "session.output_transcript.delta" ? "translation" : null;
    if (!side || typeof delta !== "string" || !delta.length) return null;
    if (typeof event_id === "string" && event_id) {
      if (seen.has(event_id)) return null;
      seen.add(event_id);
      if (seen.size > capacity) seen.delete(seen.values().next().value!);
    }
    return { side, delta, elapsedMs: typeof elapsed_ms === "number" && Number.isFinite(elapsed_ms) && elapsed_ms >= 0 ? elapsed_ms : undefined } as const;
  };
}
