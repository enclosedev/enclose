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

/** A value's hash, as the board says it (FNV-1a, 32 bits, of its UTF-8): 8 hex digits. */
export function secretHash(value: string): string {
  let hash = 0x811c9dc5
  for (const byte of bytesOf(value)) {
    hash ^= byte
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, "0")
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

/** What a board answers to a line of secrets, as electron/secrets.ts reads it. */
export type SecretAnswer =
  | { kind: "has"; name: string; hash: string }
  | { kind: "listed"; count: number }
  | { kind: "ok" }
  | { kind: "no"; why: string }
  | { kind: "restarting" }
  | { kind: "unchanged" }

/** A line the board said, where it is an answer about secrets: null where it is not. */
export function secretAnswerOf(line: string): SecretAnswer | null {
  const said = /^enclose-secret (.*)$/.exec(line.trim())
  if (!said) return null
  const rest = said[1]
  let found = /^has ([A-Z][A-Z0-9_]{0,14}) ([0-9a-f]{8})$/.exec(rest)
  if (found) return { kind: "has", name: found[1], hash: found[2] }
  found = /^listed (\d+)$/.exec(rest)
  if (found) return { kind: "listed", count: Number(found[1]) }
  if (rest === "ok") return { kind: "ok" }
  if (rest === "restarting") return { kind: "restarting" }
  if (rest === "unchanged") return { kind: "unchanged" }
  found = /^no (.*)$/.exec(rest)
  return found ? { kind: "no", why: found[1] } : null
}

/**
 * What to send to a board that has `had` (each name's hash, as it listed them) for it to
 * have `wanted` (each name's value): those to set, those it has already, and those to
 * take off it, which the app no longer keeps.
 */
export function secretsPlan(
  had: Record<string, string>,
  wanted: Record<string, string>
): { set: string[]; same: string[]; erase: string[] } {
  const set: string[] = []
  const same: string[] = []
  for (const name of Object.keys(wanted).sort())
    (had[name] === secretHash(wanted[name]) ? same : set).push(name)
  const erase = Object.keys(had)
    .filter((name) => !(name in wanted))
    .sort()
  return { set, same, erase }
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
