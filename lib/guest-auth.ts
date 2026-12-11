import type { Session, SupabaseClient } from "@supabase/supabase-js";

let pending: Promise<Session> | undefined;

export function ensureGuestSession(client: SupabaseClient): Promise<Session> {
  if (pending) return pending;

  async function resumeOrCreate() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (data.session) return data.session;

    const result = await client.auth.signInAnonymously();
    if (result.error) throw result.error;
    if (!result.data.session) throw new Error("Guest session unavailable.");
    return result.data.session;
  }

  // Coordinate simultaneous first visits in tabs on the same origin.
  async function open(): Promise<Session> {
    const locks = navigator.locks;
    if (locks) return await locks.request("puente-guest-session", resumeOrCreate);
    return resumeOrCreate();
  }
  pending = open().finally(() => { pending = undefined; });
  return pending;
}
