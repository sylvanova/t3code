export interface MessageSoundCursor {
  readonly thread: string;
  readonly ordinal: number;
}

interface Row {
  readonly visibility: string;
  readonly item: { readonly ordinal: number; readonly type: string };
}

// Local ordinals increase across a thread. Prepending history, mounting a thread,
// and streaming more text into the same message must all stay silent.
export function nextMessageSound(
  previous: MessageSoundCursor | null,
  thread: string,
  rows: readonly Row[],
) {
  const same = previous?.thread === thread;
  const before = same ? previous.ordinal : -1;
  let ordinal = before;
  let play = false;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!;
    if (row.visibility !== "local") continue;
    if (row.item.ordinal <= before) break;
    ordinal = Math.max(ordinal, row.item.ordinal);
    if (same && row.item.type === "assistant_message") play = true;
  }
  return { cursor: { thread, ordinal }, play };
}
