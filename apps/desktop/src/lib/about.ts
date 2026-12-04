// What a turn of a conversation is about, of a project's boards and firmware: told from
// what was asked for and from what the agent has done since (the files it read and
// wrote, the commands it ran), so that the project map can light the card of the thing
// the agent is at before it has changed anything of it, and while it only reads, thinks
// or builds.
import type { ThreadItem } from "@shared/api"

/** One of a project's firmware or boards, by what it goes by (a board's id). */
export type About = { kind: "firmware" | "board"; name: string }

/** What there is in a project for a turn to be about. */
export type Things = {
  firmware: readonly { name: string; board: string | null }[]
  boards: readonly { id: string; name: string }[]
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** Where a name stands in a text as a word of its own (not part of a longer one): -1 if nowhere. */
function named(text: string, name: string): number {
  const found = new RegExp(
    `(?:^|[^A-Za-z0-9_-])(${escaped(name)})(?![A-Za-z0-9_-])`,
    "i"
  ).exec(text)
  return found ? found.index + found[0].length - name.length : -1
}

const firmwareOf = (things: Things, name: string): About | null =>
  things.firmware.some((one) => one.name === name)
    ? { kind: "firmware", name }
    : null
const boardOf = (things: Things, id: string): About | null =>
  things.boards.some((one) => one.id === id)
    ? { kind: "board", name: id }
    : null

/**
 * What a message is about, from what it says and the board it was written of (`board`,
 * by its id or its name), if any. A firmware it names; or, where it speaks of firmware
 * or of flashing, the firmware of that board, or the only one there is. Otherwise the
 * board it was written of, or one it names. Null where it is about neither: the model.
 */
export function aboutSaid(
  text: string,
  board: string | null | undefined,
  things: Things
): About | null {
  const of =
    things.boards.find((one) => one.id === board || one.name === board) ?? null
  const called = things.firmware.find((one) => named(text, one.name) >= 0)
  if (called) return { kind: "firmware", name: called.name }
  if (/\b(firmware|flash(ed|es|ing)?|reflash\w*)\b/i.test(text)) {
    const theirs = of
      ? things.firmware.filter((one) => one.board === of.id)
      : things.firmware
    if (theirs.length === 1) return { kind: "firmware", name: theirs[0].name }
    if (things.firmware.length === 1)
      return { kind: "firmware", name: things.firmware[0].name }
  }
  if (of) return { kind: "board", name: of.id }
  const said = things.boards.find(
    (one) => text.toLowerCase().includes(one.name.toLowerCase()) && one.name
  )
  if (said) return { kind: "board", name: said.id }
  if (
    /\b(pcb|circuit board|gerbers?)\b/i.test(text) &&
    things.boards.length === 1
  )
    return { kind: "board", name: things.boards[0].id }
  return null
}

/**
 * What a thing the agent did is about, from how the conversation says it (a file read
 * or written, a command run): the firmware or board whose files it names, the last of
 * them where it names several; or the one the app's own script was run on. Null where
 * it names none, which says nothing of what the agent is at.
 */
export function aboutDone(detail: string, things: Things): About | null {
  let found: { at: number; about: About } | null = null
  const take = (at: number, about: About | null) => {
    if (about && (!found || at >= found.at)) found = { at, about }
  }
  for (const one of detail.matchAll(
    /(?:^|[^A-Za-z0-9_.-])firmware\/([A-Za-z0-9][\w-]*)/g
  ))
    take(one.index, firmwareOf(things, one[1]))
  for (const one of detail.matchAll(
    /(?:^|[^A-Za-z0-9_.-])pcb\/(?:build\/)?([A-Za-z0-9][\w-]*)\./g
  ))
    take(one.index, boardOf(things, one[1]))
  // the app's own scripts, run on one by name: or on the only one there is
  const script = (
    file: string,
    names: readonly string[],
    kind: About["kind"]
  ) => {
    const at = detail.indexOf(file)
    if (at < 0) return
    const rest = detail.slice(at + file.length)
    const called = names.find((name) => named(rest, name) >= 0)
    const name = called ?? (names.length === 1 ? names[0] : null)
    if (name) take(at, { kind, name })
  }
  script(
    "firmware.mjs",
    things.firmware.map((one) => one.name),
    "firmware"
  )
  script(
    "board.mjs",
    things.boards.map((one) => one.id),
    "board"
  )
  return (found as { at: number; about: About } | null)?.about ?? null
}

/**
 * What the turn under way in a conversation is about, from what has been said and done
 * in it (`items`, the whole conversation or the end of it): what the last message asked
 * for, until the agent does something that names another thing, and then that.
 */
export function aboutTurn(
  items: readonly ThreadItem[],
  things: Things
): About | null {
  let from = items.length
  while (from > 0 && items[from - 1].kind !== "user") from--
  const asked = items[from - 1]
  let about =
    asked?.kind === "user" ? aboutSaid(asked.text, asked.board, things) : null
  for (const item of items.slice(from))
    if (item.kind === "tool") about = aboutDone(item.detail, things) ?? about
  return about
}
