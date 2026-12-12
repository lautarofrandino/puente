import type { Language } from "./languages";
import type { MemorySegment } from "./memory-adapter";

export type ConversationTurn = MemorySegment & { side: 0 | 1; target: Language; originalLanguage?: Language };
export type ConversationCheckpoint = {
  id: string;
  language: Language;
  durationMs: number;
  segments: ConversationTurn[];
};

export function conversationOutboxPrefix(ownerId: string) {
  return `puente-authorized-conversation:${ownerId}:`;
}

// Only retry the owner's still-current, authorized local copy. A newer write wins.
export async function recoverConversations(
  storage: Storage,
  ownerId: string,
  signal: AbortSignal,
  save: (checkpoint: ConversationCheckpoint) => Promise<void>,
) {
  const prefix = conversationOutboxPrefix(ownerId);
  for (const key of Object.keys(storage).filter((key) => key.startsWith(prefix))) {
    if (signal.aborted) return;
    try {
      const serialized = storage.getItem(key);
      if (!serialized) continue;
      const { expiresAt, checkpoint } = JSON.parse(serialized);
      if (!Number.isFinite(expiresAt) || !checkpoint?.id || key !== prefix + checkpoint.id) continue;
      if (expiresAt <= Date.now()) {
        storage.removeItem(key);
        continue;
      }
      if (!Array.isArray(checkpoint.segments) || !checkpoint.segments.length) continue;
      await save(checkpoint);
      if (!signal.aborted && storage.getItem(key) === serialized) storage.removeItem(key);
    } catch {
      /* Keep unacknowledged authorized text for the next retry. */
    }
  }
}
