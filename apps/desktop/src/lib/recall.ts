// What was said before in a conversation, brought back to the message box with the up
// arrow, as a terminal does with what was typed at it.

import type { Said, ThreadItem } from "@shared/api"
import { withoutMark } from "@shared/pictures"

/** A message that was sent, as it comes back: which one it is, and its words. */
export type Recalled = { id: string; text: string }

/** Whether the user wrote a message, and not the app or an agent in their name. */
const written = (item: Said) =>
  !item.lookOver &&
  !item.assembly &&
  !item.version &&
  item.madeFrom === undefined &&
  item.handedFrom === undefined &&
  item.fitting === undefined

/**
 * What the user wrote in a conversation, the oldest first, with what waits its turn
 * last. Only the words come back: the pictures that went with them do not, so neither
 * do their marks. One with no words is left out, and the same said twice running is there
 * once.
 */
export function saidIn(items: ThreadItem[], queued: Said[] = []): Recalled[] {
  const out: Recalled[] = []
  for (const item of [...items, ...queued]) {
    if (item.kind !== "user" || !written(item)) continue
    const text = (item.pictures ?? [])
      .reduce((left, picture) => withoutMark(left, picture.number), item.text)
      .trim()
    if (!text) continue
    if (out.at(-1)?.text === text) out.pop()
    out.push({ id: item.id, text })
  }
  return out
}

/**
 * The message before (-1) or after (1) the one that is in the box, or the last one
 * where none is (`at` is null). Null where there is none that way.
 */
export function stepIn(
  said: Recalled[],
  at: string | null,
  by: -1 | 1
): Recalled | null {
  const here =
    at === null ? said.length : said.findIndex((one) => one.id === at)
  return here < 0 ? null : (said[here + by] ?? null)
}
