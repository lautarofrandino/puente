export function playbackQueue<T>(run: (item: T, signal: AbortSignal) => Promise<void>, capacity: number) {
  let active: AbortController | undefined;
  const pending: T[] = [];

  async function advance() {
    if (active || !pending.length) return;
    const item = pending.shift()!;
    const controller = new AbortController();
    active = controller;
    try { await run(item, controller.signal); }
    finally {
      active = undefined;
      void advance();
    }
  }

  return {
    enqueue(item: T) {
      if (pending.length >= capacity) return false;
      pending.push(item);
      void advance();
      return true;
    },
    stop() {
      pending.length = 0;
      active?.abort();
    },
  };
}
