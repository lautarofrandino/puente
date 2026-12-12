import type { Language } from "./languages";

export type RoomPeer = { id?: string; source?: Language; muted?: boolean; name?: string; language?: Language; speaking?: boolean };

export function roomErrorCode(error?: { code?: string } | null) {
  const code = error?.code;
  return typeof code === "string" && /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(code) ? code : undefined;
}

export function invitationCode(value: string, parameter: "connect" | "room" = "connect") {
  let code = value.trim();
  if (code.includes("://")) {
    try { code = new URL(code).searchParams.get(parameter) ?? ""; }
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

// Supabase reuses channels by topic. Never subscribe while its old instance is leaving.
const closing = new WeakMap<object, Map<string, Promise<void>>>();
export function roomSubscription(client: object, topic: string, start: () => () => Promise<unknown>, failed: () => void = () => {}) {
  const pending = closing.get(client) ?? new Map<string, Promise<void>>();
  closing.set(client, pending);
  let disposed = false;
  let stop: (() => Promise<unknown>) | undefined;
  void (pending.get(topic) ?? Promise.resolve()).then(() => {
    if (!disposed) stop = start();
  }).catch(() => { if (!disposed) failed(); });
  return () => {
    if (disposed) return;
    disposed = true;
    if (!stop) return;
    const done = stop().then(() => {}, () => {}).finally(() => {
      if (pending.get(topic) === done) pending.delete(topic);
    });
    pending.set(topic, done);
  };
}

export function mergeRoomFeed<T extends { id: string; created_at: string }>(current: T[], rows: T[]) {
  const combined = new Map(current.map(row => [row.id, row]));
  for (const row of rows) combined.set(row.id, row);
  const next = [...combined.values()].sort((a,b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).slice(-50);
  return current.length === next.length && current.every((row, i) => row.id === next[i].id) ? current : next;
}

export function retryDelay(attempt: number) {
  return Math.min(30000, 4000 * 2 ** Math.min(attempt, 3));
}

// A network failure leaves membership unknown. Only an explicit denial revokes access.
export function membershipMonitor(
  read:()=>PromiseLike<{data:unknown;error:unknown}>,
  report:(state:"allowed"|"denied"|"unknown")=>void,
) {
  let active=true;
  let running=false;
  let again=false;
  async function check(){
    if(!active) return;
    if(running){again=true;return;}
    running=true;
    let state:"allowed"|"denied"|"unknown"="unknown";
    try {
      const {data,error}=await read();
      if(!error && typeof data==="boolean") state=data?"allowed":"denied";
    } catch { /* A retry follows on resume or the next heartbeat. */ }
    running=false;
    if(!active) return;
    if(state==="denied") active=false;
    report(state);
    if(again && active){again=false;await check();}
  }
  return {check,dispose:()=>{active=false;}};
}
