export type ConversationState = "ready" | "opening" | "listening" | "translating" | "playing" | "paused" | "reconnecting" | "finished" | "saving" | "error";

export function conversationControls(state: ConversationState, continuous: boolean, started: boolean) {
  const finished = state === "finished" || state === "saving";
  const paused = state === "paused";
  const busy = state === "opening" || state === "listening" || state === "translating" || state === "reconnecting";
  return {
    finished,
    canRecord: !finished && !paused && !busy && !continuous,
    canWrite: !finished && !busy && !continuous,
    canReplay: !busy && !continuous && state !== "saving",
    canConfigureLanguage: !busy && !finished && !continuous,
    canPause: !finished && !paused && (busy || continuous || state === "playing"),
    canEnd: !finished && (started || busy || continuous || paused || state === "playing"),
  };
}

export function swapConversationLanguages<T extends { language: string; source: string }>([first, second]: [T, T]): [T, T] {
  return [
    { ...first, language: second.language, source: second.source },
    { ...second, language: first.language, source: first.source },
  ];
}

export function followsLatest(scrollTop: number, clientHeight: number, scrollHeight: number) {
  return scrollHeight - (scrollTop + clientHeight) < 64;
}
