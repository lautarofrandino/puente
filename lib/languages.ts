import type { ExploreMeta } from "./explore";
export const languages = {
  en: "English", es: "Español", pt: "Português", fr: "Français",
  de: "Deutsch", it: "Italiano", ja: "日本語", ko: "한국어", zh: "中文",
} as const;

export type Language = keyof typeof languages;

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && Object.hasOwn(languages, value);
}

export const memoryFields = {
  keyPoints: ["Key takeaways", "Aprendizajes"],
  concepts: ["Concepts", "Conceptos"],
  questions: ["Open questions", "Preguntas pendientes"],
  mentions: ["People and organizations", "Personas y organizaciones"],
  ideas: ["Ideas", "Ideas"],
  decisions: ["Decisions", "Decisiones"],
  opportunities: ["Opportunities", "Oportunidades"],
  nextSteps: ["Next steps", "Próximos pasos"],
  tasks: ["Tasks", "Tareas"],
} as const;

export type Notes = { classification?:string; project?:{id:string;name:string}; explore?: ExploreMeta; title: string; summary: string } & Record<keyof typeof memoryFields, string[]>;

export type SessionKind = "event" | "conversation" | "team";

export type Session = {
  kind?: SessionKind;
  room_context?: {kind:"idea"|"decision"|"task";body:string;done:boolean}[] | null;
  moments?: number[];
  conversation_meta?: { durationMs?: number; participants?: number[]; sourceLanguages?: Language[]; targetLanguages?: Language[] } | null;
  id: string;
  created_at: string;
  language: Language;
  source: string;
  translation: string;
  notes: Partial<Notes> | null;
};

export const releaseLanguages = Object.fromEntries(
  (["en", "es", "pt", "fr", "de", "ja"] as const).map((code) => [code, languages[code]]),
) as Record<"en" | "es" | "pt" | "fr" | "de" | "ja", string>;
