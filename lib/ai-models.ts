// Server catalog. Prices in USD, reviewed 2026-12-12. See docs/FASE_9.md.
const text = { model: "gpt-6-luna", reasoning: { effort: "none" } } as const;
const realtimeSpeech = process.env.PUENTE_REALTIME_SPEECH === "1";
export const speechModels = {
  realtime: {model:"gpt-realtime-2.1-mini",transport:"realtime"},
  legacy: {model:"gpt-4o-mini-tts",transport:"speech",shutdown:"2027-01-06"},
} as const;
export const models = {
  textTranslation: text,
  summary: text,
  context: text,
  memory: text,
  transcription: { model: "gpt-transcribe" },
  liveTranslation: { model: "gpt-realtime-translate" },
  liveTranscription: { model: "gpt-realtime-whisper" },
  speech: realtimeSpeech ? speechModels.realtime : speechModels.legacy,
} as const;
export type Capability = keyof typeof models;
export const features = {
  translate: "textTranslation",
  room_translate: "textTranslation",
  board_translate: "textTranslation",
  conversation_audio: "textTranslation",
  audio: "textTranslation",
  transcribe: "transcription",
  summarize: "summary",
  room_summary: "summary",
  room_ask: "context",
  ask_live: "context",
  ask: "memory",
  speech: "speech",
  live: "liveTranslation",
} as const;
export type Feature = keyof typeof features;
export const prices = {
  liveMinutes: 0.034,
  transcribeMinutes: 0.0045,
  textInput: 0.1 / 1e6,
  cachedInput: 0.01 / 1e6,
  cacheWrite: 0.125 / 1e6,
  textOutput: 0.5 / 1e6,
  voiceInput: 0.6 / 1e6,
  voiceOutput: (realtimeSpeech ? 20 : 12) / 1e6,
};
