// A firmware's secrets (a Wi-Fi password, a key): never in its code, nor in what is
// built of it. The firmware reads each by its name, enclose::secret("WIFI_PASSWORD")
// (kit/firmware-lib: secret.h); the user gives it in the chat when the agent asks for it,
// with a box of its own that the agent never sees what is put in; the app keeps it
// encrypted on this computer (electron/secrets.ts), and sends it to the board over USB
// after a flash, where it is kept across restarts and reflashes.
//
// One is kept for every board of a firmware, or for one board only, by its USB serial
// number (a device's own key): a board's own is sent in place of the firmware's.

/** A secret's name: a capital letter, then capitals, digits and _, 15 at most. */
export const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,14}$/
/** How long a secret may be, in bytes, and how many a board keeps. */
export const LONGEST_SECRET = 2048
export const MOST_SECRETS = 8
/** How much of one is sent in a line, in bytes. */
export const SECRET_CHUNK = 32

/** A value's bytes, as the board keeps them: UTF-8. */
const bytesOf = (value: string) => new TextEncoder().encode(value)

/** What is wrong with a secret's name, in words: null where nothing is. */
export function secretNameProblem(name: string): string | null {
  return SECRET_NAME.test(name)
    ? null
    : `${JSON.stringify(name)} is not a secret's name: a capital letter, then capitals, digits and _, 15 at most (WIFI_PASSWORD).`
}

/** What is wrong with a secret's value, in words: null where nothing is. */
export function secretValueProblem(value: string): string | null {
  if (!value) return "There is nothing in it."
  if (value.includes("\0")) return "A secret cannot hold a 0 byte."
  const bytes = bytesOf(value).length
  return bytes > LONGEST_SECRET
    ? `It is ${bytes} bytes: a secret is ${LONGEST_SECRET} at most.`
    : null
}

/** The lines that send a value to the board, after `set`: its bytes, in hex, a piece a line. */
export function secretChunks(value: string): string[] {
  const hex = [...bytesOf(value)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
  const chunks: string[] = []
  for (let at = 0; at < hex.length; at += SECRET_CHUNK * 2)
    chunks.push(hex.slice(at, at + SECRET_CHUNK * 2))
  return chunks
}

/**
 * The secrets a firmware's code reads, by their names, in order: each enclose::secret
 * with its name written out ("WIFI_PASSWORD"). `texts` are its files' contents.
 */
export function secretsInCode(texts: string[]): string[] {
  const names = new Set<string>()
  for (const text of texts)
    for (const found of text.matchAll(
      /\benclose::secret\s*\(\s*"([^"\\\n]*)"\s*\)/g
    ))
      names.add(found[1])
  return [...names].sort()
}

/** What a secret is said as, where it would be shown. */
export const REDACTED = "[secret]"

/**
 * What of a value is put out of what is shown: the whole of it, and, where it runs over
 * lines (a key, a certificate), each line of it of 8 characters or more, since a board
 * says a line at a time; and each without the spaces around it.
 */
export function secretPieces(value: string): string[] {
  const pieces = new Set<string>()
  if (value.length >= 4) pieces.add(value)
  if (value.trim().length >= 4) pieces.add(value.trim())
  if (/[\r\n]/.test(value))
    for (const line of value.split(/\r?\n|\r/))
      if (line.trim().length >= 8) pieces.add(line.trim())
  return [...pieces]
}

/**
 * A text with each of `values` put out of it, as the board's own log does (shorter than
 * 4 characters, one would be found everywhere, and is no secret to speak of).
 */
export function redactSecrets(text: string, values: string[]): string {
  let said = text
  const pieces = values.flatMap(secretPieces)
  for (const piece of pieces.sort((a, b) => b.length - a.length))
    said = said.split(piece).join(REDACTED)
  return said
}

/** What a board answers to a line of secrets, as electron/secrets.ts reads it. */
export type SecretAnswer =
  | { kind: "has"; name: string }
  /** `firmware`: what the board runs, by its name; none from a board built before 1.3.0 was out */
  | { kind: "listed"; count: number; firmware: string | null }
  | { kind: "ok" }
  | { kind: "no"; why: string }
  | { kind: "restarting" }
  | { kind: "unchanged" }

/** A line the board said, where it is an answer about secrets: null where it is not. */
export function secretAnswerOf(line: string): SecretAnswer | null {
  const said = /^enclose-secret (.*)$/.exec(line.trim())
  if (!said) return null
  const rest = said[1]
  // (a board of 1.3.0 before it was out said a hash after the name: it is let go)
  let found = /^has ([A-Z][A-Z0-9_]{0,14})(?: [0-9a-f]{8})?$/.exec(rest)
  if (found) return { kind: "has", name: found[1] }
  found = /^listed (\d+)(?: ([\w.+-]+))?$/.exec(rest)
  if (found)
    return {
      kind: "listed",
      count: Number(found[1]),
      firmware: found[2] ?? null,
    }
  if (rest === "ok") return { kind: "ok" }
  if (rest === "restarting") return { kind: "restarting" }
  if (rest === "unchanged") return { kind: "unchanged" }
  found = /^no (.*)$/.exec(rest)
  return found ? { kind: "no", why: found[1] } : null
}

/**
 * What to send to a board that has `had` (the names it listed) for it to have `wanted`
 * (each name's value): every one wanted, since the board says nothing of what it keeps
 * but names (it writes only one that differs); and those to take off it, which the user
 * took away in the app (`removed`). One the app merely does not have (its file lost, the
 * firmware renamed) is left on the board.
 */
export function secretsPlan(
  had: string[],
  wanted: Record<string, string>,
  removed: string[]
): { set: string[]; erase: string[] } {
  return {
    set: Object.keys(wanted).sort(),
    erase: had
      .filter((name) => !(name in wanted) && removed.includes(name))
      .sort(),
  }
}

/** A secret the app keeps, as the user sees it listed: never its value. */
export type KeptSecret = {
  firmware: string
  name: string
  /** the board's USB serial number, for one board's own; null for every board's */
  board: string | null
  /** when it was kept (ms) */
  at: number
}
