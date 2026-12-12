import type { Session, SessionKind } from "./languages";

function fold(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function findMemories(records: Session[], kind: SessionKind | "all", query: string) {
  const terms = fold(query.trim()).split(/\s+/).filter(Boolean);
  return records.filter((record) => {
    if (kind !== "all" && (record.kind ?? "event") !== kind) return false;
    if (!terms.length) return true;
    const notes = record.notes;
    const fields = [
      notes?.title,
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
    record.notes?.explore?.event.name?.trim() ||
    t("Untitled session", "Sesión sin título")
  );
}
