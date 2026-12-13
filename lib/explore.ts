import type { Language, Session } from "./languages";

export type EventInfo = { name: string; date: string };
export type ExploreMeta = {
  listening?: ListeningState;
  event: EventInfo;
  personal: string;
  origin: "mic" | "text";
  highlights: { ms: number; excerpt: string }[];
};
export type ExploreDraft = {
  startedAt?:string; autoAnalyze?:boolean; revision?: string;
  id: string; language: Language; event: EventInfo; personal: string; moments: number[];
  source: string; translation: string; elapsed: number;
  segments: { start_ms: number; sourceLanguage?: string; source: string; translation: string }[];
};

export const emptyEvent: EventInfo = { name: "", date: "" };
export const draftKey = (owner: string) => "puente-explore-v1:" + owner;
export function eventKey(event: EventInfo) {
  return JSON.stringify([event.name.trim().toLowerCase(), event.date]);
}
export function groupEvents(items: Session[]) {
  const groups = new Map<string, { event: EventInfo; sessions: Session[] }>();
  for (const item of items) {
    const event = item.notes?.explore?.event;
    if (item.kind !== "event" || !event?.name?.trim()) continue;
    const key = eventKey(event);
    const group = groups.get(key) ?? { event, sessions: [] };
    group.sessions.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function highlights(marks: number[], segments: ExploreDraft["segments"]) {
  return marks.map(ms => {
    const segment = segments.findLast(row => row.start_ms <= ms);
    return { ms, excerpt: (segment?.translation || segment?.source || "").trim().slice(0, 320) };
  });
}

export function importText(filename: string, bytes: ArrayBuffer) {
  if (!/\.(txt|md|markdown)$/i.test(filename) || bytes.byteLength > 24000) throw Error("format");
  const text = new TextDecoder("utf-8", {fatal:true}).decode(bytes).replace(/\r\n?/g, "\n").trim();
  if (!text || text.length > 6000 || text.includes("\0")) throw Error("content");
  return text;
}

export function readDraft(raw: string | null, valid: (code: unknown) => code is Language): ExploreDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || !valid(value.language) || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.id) ||
      typeof value.source !== "string" || typeof value.translation !== "string" ||
      typeof value.event?.name !== "string" || typeof value.event.date !== "string" ||
      typeof value.personal !== "string" || !Number.isInteger(value.elapsed) || value.elapsed < 0 ||
      !Array.isArray(value.moments) || value.moments.length > 50 || !value.moments.every((ms: number) => Number.isInteger(ms) && ms >= 0 && ms <= 10800000) ||
      !Array.isArray(value.segments) || !value.segments.every((row: ExploreDraft["segments"][number]) =>
        Number.isInteger(row.start_ms) && typeof row.source === "string" && typeof row.translation === "string")) return null;
    return value;
  } catch { return null; }
}

// The base session columns are bounded to 90k characters and segment timestamps
// to two hours. Keep a lossless timed track for long events in the owner's JSON.
export type ListeningState = {
  startedAt?:string; autoAnalyze?:boolean; revision: string;
  pending: boolean;
  elapsed: number;
  segments: ExploreDraft["segments"];
};
export const listeningLimit = 3 * 60 * 60;
export const renewalMs = 46 * 60_000;

export function listeningRow(draft: ExploreDraft, revision: string, pending: boolean) {
  const {id,language,event,personal,elapsed,segments,moments} = draft;
  const listening = {revision,pending,elapsed,segments,startedAt:draft.startedAt,autoAnalyze:!pending && draft.autoAnalyze===true};
  const explore: ExploreMeta = { event, personal, origin:"mic", highlights:highlights(moments,segments), listening };
  return {id,language,kind:"event",source:Array.from(draft.source).slice(0,90000).join(""),
    translation:Array.from(draft.translation).slice(0,90000).join(""),notes:{explore}};
}

export function expandListening(item: Session): Session {
  const track = item.notes?.explore?.listening;
  if (!track?.segments?.length) return item;
  return {...item,source:track.segments.map(s=>s.source).join(""),translation:track.segments.map(s=>s.translation).join("")};
}

export function cloudDraft(item: Session): ExploreDraft | null {
  const meta = item.notes?.explore;
  const track = meta?.listening;
  if (!meta || !track?.pending) return null;
  const {source,translation} = expandListening(item);
  return {id:item.id,language:item.language,source,translation,event:meta.event,personal:meta.personal,
    startedAt:track.startedAt,elapsed:track.elapsed,segments:track.segments,moments:meta.highlights.map(h=>h.ms),revision:track.revision};
}

// Independent keys let a new recording start while a previous one is draining.
export function finalKey(owner:string,id=""){return "puente-final-v1:"+owner+":"+id}
export function queuedFinals(storage:Storage,owner:string,id?:string){
  const keys:string[]=[];
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(key?.startsWith(finalKey(owner)) && (!id || key===finalKey(owner,id))) keys.push(key);
  }
  return keys;
}
export function includesCheckpoint(final:ExploreDraft,previous:ExploreDraft){
  return final.id===previous.id && final.language===previous.language &&
    previous.segments.every(old=>final.segments.some(next=>next.start_ms===old.start_ms &&
      next.source.startsWith(old.source) && next.translation.startsWith(old.translation)));
}
