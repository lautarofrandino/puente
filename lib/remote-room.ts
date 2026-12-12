import type { Language } from "./languages";

export type RoomPeer = { id?: string; source?: Language; muted?: boolean; name?: string; language?: Language; speaking?: boolean };

export function roomErrorCode(error?: { code?: string } | null) {
  const code = error?.code;
  return typeof code === "string" && /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(code) ? code : undefined;
}

export function invitationCode(value: string) {
  let code = value.trim();
  if (code.includes("://")) {
    try { code = new URL(code).searchParams.get("connect") ?? ""; }
    catch { return null; }
  }
  return /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(code) ? code : null;
}

export function peerFromPresence(states: Record<string, RoomPeer[]>, self: string, valid: (value: unknown) => value is Language): RoomPeer | undefined {
  for (const [id, entries] of Object.entries(states)) {
    if (id === self) continue;
    const live = entries.filter(p => !p.id || p.id === id);
    if (!live.length) continue;
    const latest = live.at(-1)!;
    const name = live.map(p => typeof p.name === 'string' ? p.name.trim().slice(0, 40) : '').filter(Boolean).at(-1);
    return {
      id, name, language: valid(latest.language) ? latest.language : undefined,
      source: valid(latest.source) ? latest.source : undefined,
      muted: live.every(p => p.muted === true),
      speaking: live.some(p => p.muted !== true && p.speaking === true),
    };
  }
}

// Only IDs received after the initial persisted snapshot are eligible for autoplay.
export function takeTranslatedTurns(ids: Set<string>, translations: Record<string, string>, busy: boolean) {
  const ready: string[] = [];
  if (!busy) for (const id of ids) {
    const text = translations[id]?.trim();
    if (!text) break;
    ids.delete(id);
    ready.push(text);
  }
  return ready;
}
