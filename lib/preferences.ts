import type { Language } from "./languages";

export const supportedVoices = ["coral", "alloy", "marin", "cedar"] as const;
type VoiceName = typeof supportedVoices[number];
export type Preferences = {
  locale: "en" | "es";
  language: Language;
  source: Language | "auto";
  voice: `openai:${VoiceName}`;
  translatedVolume: number;
  originalVolume: number;
  rate: number;
  autoplay: boolean;
  captions: boolean;
  textScale: "regular" | "large";
  reducedMotion: boolean;
  saveAfterStop: boolean;
  microphoneId: string;
  outputId: string;
};

const languages = ["en", "es", "pt", "fr", "de", "it", "ja", "ko", "zh"] as const;
export const preferenceKey = "puente-preferences-v1";

export const defaultPreferences: Preferences = {
  locale: "en", language: "en", source: "auto", voice: "openai:coral", translatedVolume: 1,
  originalVolume: 0, rate: 1, autoplay: false, captions: true, textScale: "regular",
  reducedMotion: false, saveAfterStop: true, microphoneId: "", outputId: "",
};

function number(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function normalizePreferences(value: unknown, defaults = defaultPreferences): Preferences {
  const data = value && typeof value === "object" ? value as Partial<Preferences> : {};
  const flag = (input: unknown, fallback: boolean) => typeof input === "boolean" ? input : fallback;
  const device = (input: unknown, fallback: string) => typeof input === "string" && input.length <= 256 ? input : fallback;
  return {
    locale: data.locale === "es" || data.locale === "en" ? data.locale : defaults.locale,
    language: data.language && languages.includes(data.language) ? data.language : defaults.language,
    source: data.source && (data.source === "auto" || languages.includes(data.source)) ? data.source : defaults.source,
    voice: typeof data.voice === "string" && /^openai:(coral|alloy|marin|cedar)$/.test(data.voice) ? data.voice : defaults.voice,
    translatedVolume: number(data.translatedVolume, defaults.translatedVolume, 0, 1),
    originalVolume: number(data.originalVolume, defaults.originalVolume, 0, 1),
    rate: number(data.rate, defaults.rate, .7, 1.4),
    autoplay: flag(data.autoplay, defaults.autoplay),
    captions: flag(data.captions, defaults.captions),
    textScale: data.textScale === "large" || data.textScale === "regular" ? data.textScale : defaults.textScale,
    reducedMotion: flag(data.reducedMotion, defaults.reducedMotion),
    saveAfterStop: flag(data.saveAfterStop, defaults.saveAfterStop),
    microphoneId: device(data.microphoneId, defaults.microphoneId),
    outputId: device(data.outputId, defaults.outputId),
  };
}

export function readPreferences(storage: Pick<Storage, "getItem">, locales: readonly string[]) {
  const browser = locales.map((locale) => locale.toLowerCase().split("-")[0]);
  const defaults = normalizePreferences({
    locale: browser.find((locale) => locale === "en" || locale === "es"),
    language: browser.find((locale) => languages.includes(locale as Language)),
  });
  try {
    const saved = storage.getItem(preferenceKey);
    if (saved) return normalizePreferences(JSON.parse(saved), defaults);
  } catch { /* Ignore corrupt local data. */ }
  const volume = storage.getItem("puente-volume");
  return normalizePreferences({
    locale: storage.getItem("puente-interface-language"),
    language: storage.getItem("puente-translation-language"),
    voice: storage.getItem("puente-voice-uri"),
    translatedVolume: volume === null ? undefined : Number(volume),
    autoplay: storage.getItem("puente-voice") === "on",
  }, defaults);
}

export function accountPreferences(value: Preferences) {
  const { microphoneId: _microphone, outputId: _output, ...shared } = value;
  return shared;
}
