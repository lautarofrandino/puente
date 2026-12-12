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
