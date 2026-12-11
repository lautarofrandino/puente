import type { SupabaseClient } from "@supabase/supabase-js";
import type { Language } from "./languages";

export type MemorySegment = { start_ms: number; source: string; translation: string };

export async function persistMemory(client: SupabaseClient, options: {
  id: string; language: Language; source: string; translation: string; segments: MemorySegment[]; roomId?: string; moments?: number[];
}) {
  const payload = { p_id: options.id, p_language: options.language, p_source: options.source,
    p_translation: options.translation, p_segments: options.segments };
  if (options.moments?.length && !options.roomId) {
    return client.rpc("connection_save_event", { ...payload, p_moments: options.moments });
  }
  if (!options.roomId) return client.rpc("puente_save_session", payload);
  const result = await client.rpc("puente_save_room_memory", { ...payload, p_room: options.roomId });
  return result.error?.code === "PGRST202" ? client.rpc("puente_save_session", payload) : result;
}
