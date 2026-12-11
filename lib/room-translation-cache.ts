import { createHash } from "node:crypto";
import type { Language } from "./languages";

type Message = { id: string; body: string };
type Translation = { id: string; text: string };
type Entry = { result: Promise<string | undefined>; until: number };
const translations = new Map<string, Entry>();
const lifetime = 10 * 60_000;
const limit = 2_000;

/** The caller must already have authorized and loaded all messages from this room. */
export async function cachedRoomTranslations(
  room: string,
  language: Language,
  messages: Message[],
  translate: (missing: Message[]) => Promise<Translation[]>,
): Promise<Translation[]> {
  const now = Date.now();
  const keyOf = (message: Message) => `${room}:${language}:${message.id}:${createHash("sha256").update(message.body).digest("hex")}`;
  const misses = new Map<string, Message>();
  const results: { message: Message; key: string; result?: Entry["result"] }[] = messages.map((message) => {
    const key = keyOf(message);
    const cached = translations.get(key);
    if (cached && cached.until > now) return { message, key, result: cached.result };
    if (cached) translations.delete(key);
    misses.set(key, message);
    return { message, key, result: undefined };
  });

  if (misses.size) {
    // Defer the batch until its keys are visible to other requests.
    const batch = Promise.resolve().then(() => translate([...misses.values()]))
      .then((output) => new Map(output.map(({ id, text }) => [id, text])));
    for (const item of results) {
      if (item.result) continue;
      const active = translations.get(item.key);
      if (active) {
        item.result = active.result;
        continue;
      }
      const entry: Entry = { until: now + lifetime, result: Promise.resolve(undefined) };
      entry.result = batch.then((output) => {
        const text = output.get(item.message.id)?.trim();
        if (!text && translations.get(item.key) === entry) translations.delete(item.key);
        return text || undefined;
      }).catch((error) => {
        if (translations.get(item.key) === entry) translations.delete(item.key);
        throw error;
      });
      translations.set(item.key, entry);
      item.result = entry.result;
      if (translations.size > limit) translations.delete(translations.keys().next().value!);
    }
  }

  const output = await Promise.all(results.map(async ({ message, result }) => ({
    id: message.id, text: await result,
  })));
  return output.flatMap(({ id, text }) => text ? [{ id, text }] : []);
}
