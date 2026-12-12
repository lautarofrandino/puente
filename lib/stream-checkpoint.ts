type Tracks = { source: string; translation: string };

function completePrefix(text: string) {
  let end = 0;
  for (const match of text.matchAll(/[。！？]+|[.!?]+(?=\s|$)/gu)) end = match.index + match[0].length;
  return end;
}

/** Provider deltas are append-only. Commit complete prefixes from both tracks together. */
export function streamCheckpoint() {
  const cursor = { source: 0, translation: 0 };
  const take = (tracks: Tracks, drained = false): Tracks | null => {
    const source = tracks.source.slice(cursor.source);
    const translation = tracks.translation.slice(cursor.translation);
    const sourceEnd = drained ? source.length : completePrefix(source);
    const translationEnd = drained ? translation.length : completePrefix(translation);
    const next = { source: source.slice(0, sourceEnd).trim(), translation: translation.slice(0, translationEnd).trim() };
    if (!next.source || !next.translation) return null;
    cursor.source += sourceEnd;
    cursor.translation += translationEnd;
    return next;
  };
  return Object.assign(take, {
    pending: (tracks: Tracks): Tracks => ({ source: tracks.source.slice(cursor.source), translation: tracks.translation.slice(cursor.translation) }),
  });
}
