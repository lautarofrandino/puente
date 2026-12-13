import type { Session, SessionKind } from "./languages";

function fold(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export type Collection = SessionKind | "all" | "listening" | "events" | "ideas" | "lessons" | "actions";
export function memoryTime(record: Session) {
  const start = record.notes?.explore?.listening?.startedAt;
  return start && Number.isFinite(Date.parse(start)) ? start : record.created_at;
}
export function memoryDuration(record: Session) {
  const seconds =
    record.notes?.explore?.listening?.elapsed ?? (record.conversation_meta?.durationMs ?? 0) / 1000;
  return seconds > 0
    ? Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0")
    : "";
}
export function findMemories(records: Session[], kind: Collection, query: string) {
  const terms = fold(query.trim()).split(/\s+/).filter(Boolean);
  return records.filter((record) => {
    const n = record.notes;
    switch (kind) {
      case "all":
        break;
      case "events":
        if (!n?.explore?.event?.name?.trim()) return false;
        break;
      case "listening":
        if (n?.explore?.origin !== "mic") return false;
        break;
      case "ideas":
        if (!n?.ideas?.length && !record.room_context?.some((x) => x.kind === "idea")) return false;
        break;
      case "lessons":
        if (!n?.keyPoints?.length) return false;
        break;
      case "actions":
        if (
          !n?.tasks?.length &&
          !n?.nextSteps?.length &&
          !record.room_context?.some((x) => x.kind === "task")
        )
          return false;
        break;
      default:
        if ((record.kind ?? "event") !== kind) return false;
    }
    if (!terms.length) return true;
    const notes = record.notes;
    const fields = [
      notes?.title,
      notes?.classification,
      notes?.project?.name,
      notes?.summary,
      notes?.explore?.event.name,
      notes?.explore?.personal,
      record.source,
      record.translation,
      ...Object.values(notes ?? {})
        .filter(Array.isArray)
        .flat(),
    ];
    const text = fold(fields.filter((value) => typeof value === "string").join(" "));
    return terms.every((term) => text.includes(term));
  });
}

export function memoryLabel(record: Session, t: (en: string, es: string) => string) {
  if (record.kind === "team") return t("Build", "Construir");
  if (record.kind === "conversation") return t("Connect", "Conectar");
  return record.notes?.explore?.listening?.pending
    ? t("Explore · draft", "Explorar · borrador")
    : t("Explore", "Explorar");
}

export function memoryTitle(record: Session, t: (en: string, es: string) => string) {
  return (
    record.notes?.title?.trim() ||
    record.notes?.project?.name ||
    record.notes?.explore?.event.name?.trim() ||
    t("Untitled session", "Sesión sin título")
  );
}

// Keep inferred links local and navigational. They never extend an AI query.
export function relatedMemories(record: Session, history: Session[]) {
  const normalized = (value: string) =>
    " " +
    fold(value)
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim() +
    " ";
  if (record.notes?.explore?.origin !== "mic") return [];
  const transcript = normalized(record.source + "\n" + record.translation);
  const matches = new Map<string, Session>();
  const ambiguous = new Set<string>();
  for (const row of history) {
    if (row.id === record.id || row.notes?.explore?.listening?.pending) continue;
    const project = row.notes?.project;
    const event = row.notes?.explore?.event;
    const name = normalized(project?.name ?? event?.name ?? "");
    if (name.trim().length < 8 || !transcript.includes(name)) continue;
    const previous = matches.get(name);
    if (
      previous &&
      (previous.notes?.project?.id !== project?.id || previous.notes?.explore?.event.date !== event?.date)
    )
      ambiguous.add(name);
    else if (!previous) matches.set(name, row);
  }
  return [...matches]
    .filter(([name]) => !ambiguous.has(name))
    .map(([, row]) => row)
    .slice(0, 4);
}
