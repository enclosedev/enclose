// A firmware's secrets, as the app keeps them and sends them to a board (see
// shared/secrets-format.ts). Each is kept encrypted with the system's own keeping (the
// Keychain on a Mac, the keyring on Linux, DPAPI on Windows), in one file of the app's
// that only its user may read; a machine with nowhere safe to keep them keeps none. What
// is sent goes to the board over its serial port, a line at a time, through a script run
// with the Python the firmware's script set up (isolated: -I), and is read off stdin,
// never off its command line, which anything on the machine may see; only to a board
// plugged in over USB, and only once it says it runs the firmware they are for.
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

import {
  MOST_SECRETS,
  secretChunks,
  secretAnswerOf,
  secretNameProblem,
  secretsInCode,
  secretsPlan,
  secretValueProblem,
  type KeptSecret,
  type SecretAnswer,
} from "../shared/secrets-format"
import { setAside, writeWhole } from "./atomic"
import type { Vault } from "./settings"

const FORMAT = 1

type Kept = KeptSecret & { project: string; sealed: string }
/**
 * One the user took away: taken off each board of the firmware it is sent to (or the one
 * board, for its own), until one of its name is kept again. Only these are ever erased
 * from a board: one the app merely does not have is left where it is.
 */
type Removed = KeptSecret & { project: string }

/** What a firmware is called, as the store has it: the name of its folder. */
const FIRMWARE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/** Said where secrets cannot be kept on this machine. */
export const NO_KEEPING =
  "This computer has nowhere safe to keep secrets (on Linux: no keyring, such as GNOME Keyring or KWallet, is running), so none can be kept."

export class Secrets {
  private kept: Kept[] | null = null
  private removed: Removed[] = []
  private readonly file: string
  private readonly vault: Vault | null

  constructor(file: string, vault: Vault | null) {
    this.file = file
    this.vault = vault
  }

  /** Why secrets cannot be kept here: null where they can. */
  unavailable(): string | null {
    return this.vault ? null : NO_KEEPING
  }

  private all(): Kept[] {
    if (this.kept) return this.kept
    let read: unknown = null
    try {
      read = JSON.parse(fs.readFileSync(this.file, "utf8"))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        setAside(this.file)
    }
    const file = read as { kept?: unknown; removed?: unknown } | null
    const listed = (list: unknown) =>
      Array.isArray(list)
        ? list.filter(
            (one): one is Removed =>
              typeof one === "object" &&
              one !== null &&
              typeof one.project === "string" &&
              typeof one.firmware === "string" &&
              FIRMWARE.test(one.firmware) &&
              typeof one.name === "string" &&
              secretNameProblem(one.name) === null &&
              (one.board === null || typeof one.board === "string") &&
              typeof one.at === "number"
          )
        : []
    this.removed = listed(file?.removed)
    this.kept = listed(file?.kept).filter(
      (one): one is Kept => typeof (one as Kept).sealed === "string"
    )
    return this.kept
  }

  private write() {
    writeWhole(
      this.file,
      `${JSON.stringify({ format: FORMAT, kept: this.all(), removed: this.removed }, null, 1)}\n`,
      0o600
    )
  }

  /**
   * Keep a secret of a project's firmware, for every board of it, or for one (`board`,
   * its USB serial number), in place of what was kept for the same.
   */
  keep(
    project: string,
    firmware: string,
    name: string,
    value: string,
    board: string | null,
    now = Date.now()
  ) {
    if (!this.vault) throw new Error(NO_KEEPING)
    if (!FIRMWARE.test(firmware))
      throw new Error(`There is no firmware ${JSON.stringify(firmware)}.`)
    const wrong = secretNameProblem(name) ?? secretValueProblem(value)
    if (wrong) throw new Error(wrong)
    const others = this.all().filter(
      (one) => !same(one, project, firmware, name, board)
    )
    const names = new Set(
      others
        .filter((one) => one.project === project && one.firmware === firmware)
        .map((one) => one.name)
    )
    if (!names.has(name) && names.size >= MOST_SECRETS)
      throw new Error(
        `A firmware has ${MOST_SECRETS} secrets at most: a board keeps no more.`
      )
    this.removed = this.removed.filter(
      (one) => !same(one, project, firmware, name, board)
    )
    this.kept = [
      ...others,
      {
        project,
        firmware,
        name,
        board,
        at: now,
        sealed: this.vault.seal(value),
      },
    ]
    this.write()
  }

  /**
   * Take a secret away: whether there was one. It is taken off the boards it was sent to
   * as they are next sent theirs.
   */
  remove(
    project: string,
    firmware: string,
    name: string,
    board: string | null,
    now = Date.now()
  ): boolean {
    const before = this.all()
    const after = before.filter(
      (one) => !same(one, project, firmware, name, board)
    )
    if (after.length === before.length) return false
    this.kept = after
    this.removed = [
      ...this.removed.filter(
        (one) => !same(one, project, firmware, name, board)
      ),
      { project, firmware, name, board, at: now },
    ]
    this.write()
    return true
  }

  /** Every secret of a project's, gone with it (what its boards keep is left on them). */
  forget(project: string) {
    const before = this.all()
    const after = before.filter((one) => one.project !== project)
    const removed = this.removed.filter((one) => one.project !== project)
    if (
      after.length === before.length &&
      removed.length === this.removed.length
    )
      return
    this.kept = after
    this.removed = removed
    this.write()
  }

  /** The names the user took away of a firmware's, for a board (its USB serial number). */
  removedFor(
    project: string,
    firmware: string,
    board: string | null
  ): string[] {
    this.all()
    return [
      ...new Set(
        this.removed
          .filter(
            (one) =>
              one.project === project &&
              one.firmware === firmware &&
              (one.board === null || one.board === board)
          )
          .map((one) => one.name)
      ),
    ]
  }

  /** What is kept for a project, by name: never a value. */
  list(project: string, firmware?: string): KeptSecret[] {
    return this.all()
      .filter(
        (one) =>
          one.project === project &&
          (firmware === undefined || one.firmware === firmware)
      )
      .map(({ firmware, name, board, at }) => ({ firmware, name, board, at }))
      .sort(
        (a, b) =>
          a.firmware.localeCompare(b.firmware) ||
          a.name.localeCompare(b.name) ||
          (a.board ?? "").localeCompare(b.board ?? "")
      )
  }

  /**
   * Every value kept for a firmware, its boards' own among them: what is put out of what
   * its boards say before it is shown (see redactSecrets). None where none can be read.
   */
  everyValue(project: string, firmware: string): string[] {
    if (!this.vault) return []
    const values: string[] = []
    for (const one of this.all())
      if (one.project === project && one.firmware === firmware)
        try {
          values.push(this.vault.unseal(one.sealed))
        } catch {
          // (sealed on another machine, or under another key: nothing to put out)
        }
    return values
  }

  /**
   * What a board of a firmware is to have, each name's value: the firmware's, with the
   * board's own (by its USB serial number) in place of any of the same name.
   */
  values(
    project: string,
    firmware: string,
    board: string | null
  ): Record<string, string> {
    if (!this.vault) throw new Error(NO_KEEPING)
    const values: Record<string, string> = {}
    const mine = this.all().filter(
      (one) => one.project === project && one.firmware === firmware
    )
    for (const one of mine)
      if (one.board === null) values[one.name] = this.vault.unseal(one.sealed)
    for (const one of mine)
      if (one.board !== null && one.board === board)
        values[one.name] = this.vault.unseal(one.sealed)
    return values
  }
}

const same = (
  one: Removed,
  project: string,
  firmware: string,
  name: string,
  board: string | null
) =>
  one.project === project &&
  one.firmware === firmware &&
  one.name === name &&
  one.board === board

/** A board's serial port, a line at a time each way, as the script below has it. */
export type SecretLink = {
  /** the board's USB serial number, where it has one of its own */
  serial: string | null
  send(line: string): void
  /** the next answer about secrets the board gave, within `ms`: null where none came */
  next(ms: number): Promise<SecretAnswer | null>
  close(): void
}

/** What sending a board its secrets came to: each name, by what was done with it. */
export type SecretsSent = {
  set: string[]
  erased: string[]
  /** the board restarted, to read what changed */
  restarted: boolean
}

/** How long the board is given to answer a line, and to begin listening at all, ms. */
const ANSWER_MS = 3000
const LISTENING_MS = 12_000

/**
 * Give a board of `firmware` the secrets it is to have (`wanted`, each name's value),
 * which it writes where they differ from what it keeps; and take off it those the user
 * took away (`removed`). Then it restarts, where anything changed. Nothing is sent to a
 * board that does not say it runs `firmware`.
 */
export async function sendSecrets(
  link: SecretLink,
  firmware: string,
  wanted: Record<string, string>,
  removed: string[] = []
): Promise<SecretsSent> {
  // asked what it has again every second or so, until it says: one just written to is
  // still starting
  const had = new Set<string>()
  let listed: Extract<SecretAnswer, { kind: "listed" }> | null = null
  const began = Date.now()
  while (!listed && Date.now() - began < LISTENING_MS) {
    had.clear()
    link.send("enclose-secret list")
    for (;;) {
      const answer = await link.next(1200)
      if (!answer) break
      if (answer.kind === "has") had.add(answer.name)
      else if (answer.kind === "listed") {
        listed = answer
        break
      } else if (answer.kind === "no") throw new Error(refused(answer.why))
    }
  }
  if (!listed)
    throw new Error(
      "The board did not answer about secrets: it runs firmware built on Enclose's library before 1.3.0, which has none (status says which it is on). Ask the user, with a question of its own, whether to move the firmware on to the app's library, which a build and a flash do; on a yes, do that and send them again."
    )
  if (listed.firmware === null)
    throw new Error(
      "The board did not say which firmware it runs: it was built on Enclose's library before 1.3.0 was out. Nothing was sent. Ask the user, with a question of its own, whether to build and flash it on the app's library; on a yes, do that and send them again."
    )
  if (listed.firmware !== firmware)
    throw new Error(
      `The board runs ${listed.firmware}, not ${firmware}: nothing was sent to it. Send a firmware's secrets only to a board it is flashed on.`
    )

  const told = async (line: string, wanted: SecretAnswer["kind"][]) => {
    link.send(line)
    const until = Date.now() + ANSWER_MS
    for (;;) {
      const answer = await link.next(Math.max(1, until - Date.now()))
      if (!answer)
        throw new Error(
          "The board stopped answering while it was being sent its secrets."
        )
      if (answer.kind === "no") throw new Error(refused(answer.why))
      // (what it says to a list asked for again is let go)
      if (wanted.includes(answer.kind)) return answer
    }
  }
  const plan = secretsPlan([...had], wanted, removed)
  for (const name of plan.set) {
    await told(`enclose-secret set ${name}`, ["ok"])
    for (const chunk of secretChunks(wanted[name]))
      await told(`enclose-secret add ${chunk}`, ["ok"])
    await told("enclose-secret keep", ["ok"])
  }
  for (const name of plan.erase)
    await told(`enclose-secret erase ${name}`, ["ok"])
  const done = await told("enclose-secret done", ["restarting", "unchanged"])
  return {
    set: plan.set,
    erased: plan.erase,
    restarted: done.kind === "restarting",
  }
}

const refused = (why: string) => `The board would not take it: ${why}.`

/**
 * The script that holds the port: what it is given on stdin, a line of JSON at a time
 * ({"send": line}), it writes to the board; and what the board says about secrets it
 * says, {"heard": line}. {"open": true} once the port is open; {"error": ...} where it
 * could not be.
 */
const RELAY = `
import json, sys, threading, time
import serial

port, baud = sys.argv[1], int(sys.argv[2])

def say(what):
    sys.stdout.write(json.dumps(what) + "\\n")
    sys.stdout.flush()

# only a board plugged in over USB, as the system lists it, by its own name: never a
# Bluetooth port, a file, nor a port made up by a program
NOT_USB = "it is not a board plugged in over USB (devices lists the ones that are)"

def listed():
    try:
        from serial.tools import list_ports
        for one in list_ports.comports():
            if one.device == port and one.vid is not None:
                return one
    except Exception:
        pass
    return None

s = None
usb = None
error = None
end = time.time() + 10
# (kept at for a while: a board just written to is off USB as it restarts)
while time.time() < end:
    usb = listed()
    if usb is None:
        error = NOT_USB
        time.sleep(0.3)
        continue
    s = serial.Serial()
    s.port = port
    s.baudrate = baud
    s.timeout = 0.1
    s.write_timeout = 2
    # (as Espressif's own monitor has them, which restarts none of their chips)
    s.dtr = True
    s.rts = False
    try:
        s.open()
        error = None
        break
    except Exception as failed:
        error = str(failed)
        s = None
        time.sleep(0.3)
if s is None:
    say({"error": error or "the port could not be opened"})
    sys.exit(1)
say({"open": True, "serial": usb.serial_number})

def hear():
    kept = b""
    while True:
        try:
            kept += s.read(4096)
        except Exception as failed:
            say({"lost": str(failed)})
            return
        while b"\\n" in kept:
            line, kept = kept.split(b"\\n", 1)
            text = line.decode("utf-8", "replace").strip()
            if text.startswith("enclose-secret "):
                say({"heard": text})
        kept = kept[-4096:]

threading.Thread(target=hear, daemon=True).start()
first = True
for raw in sys.stdin:
    try:
        one = json.loads(raw)
    except ValueError:
        continue
    if not isinstance(one, dict) or not isinstance(one.get("send"), str):
        continue
    # (a line begun before it, half sent, is ended first)
    s.write((("\\n" if first else "") + one["send"] + "\\n").encode("utf-8"))
    first = False
try:
    s.dtr = False
except Exception:
    pass
s.close()
`

/** The script above, run with a Python, on a port: once its port is open. */
export function openLink(
  python: string,
  port: string,
  baud = 115200
): Promise<SecretLink> {
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof spawn>
    try {
      // (-I: none of Python's settings from the environment, nor modules from where
      // it is run)
      child = spawn(python, ["-I", "-u", "-c", RELAY, port, String(baud)], {
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
      })
    } catch (error) {
      return reject(error)
    }
    const heard: SecretAnswer[] = []
    let waiting: ((answer: SecretAnswer | null) => void) | null = null
    let lost: string | null = null
    let opened = false
    let kept = ""
    const link: SecretLink = {
      serial: null,
      send: (line) => {
        if (!child.stdin?.writable) return
        child.stdin.write(`${JSON.stringify({ send: line })}\n`)
      },
      next: (ms) =>
        new Promise((resolve) => {
          const first = heard.shift()
          if (first || lost !== null) return resolve(first ?? null)
          const timer = setTimeout(() => {
            waiting = null
            resolve(null)
          }, ms)
          waiting = (answer) => {
            clearTimeout(timer)
            waiting = null
            resolve(answer)
          }
        }),
      close: () => {
        child.stdin?.end()
        // (it ends as its stdin does; one that does not is stopped)
        setTimeout(() => child.kill(), 3000).unref()
      },
    }
    child.stdout?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => {
      const parts = (kept + chunk).split("\n")
      kept = parts.pop() ?? ""
      for (const part of parts) {
        let said: {
          open?: boolean
          serial?: unknown
          heard?: string
          error?: string
          lost?: string
        }
        try {
          said = JSON.parse(part)
        } catch {
          continue
        }
        if (said.open && !opened) {
          opened = true
          link.serial = ownSerial(said.serial)
          resolve(link)
        } else if (typeof said.error === "string")
          reject(
            new Error(`The board's port could not be opened: ${said.error}`)
          )
        else if (typeof said.lost === "string") {
          lost = said.lost
          waiting?.(null)
        } else if (typeof said.heard === "string") {
          const answer = secretAnswerOf(said.heard)
          if (!answer) continue
          if (waiting) waiting(answer)
          else heard.push(answer)
        }
      }
    })
    child.on("error", (error) => {
      if (!opened) reject(error)
    })
    child.on("close", () => {
      lost ??= "closed"
      waiting?.(null)
      if (!opened) reject(new Error("The board's port could not be opened."))
    })
  })
}

/** What a firmware's code is written in, where enclose::secret is looked for. */
const CODE = /\.(c|cc|cpp|cxx|h|hh|hpp|ino)$/i

/** The secrets a firmware's own code reads (not Enclose's library), by name. */
export const secretsRead = (firmwareDir: string): string[] => [
  ...secretReaders(firmwareDir).keys(),
]

/**
 * The secrets a firmware's own code reads, each with the files that read it, within the
 * firmware's folder: what the user is shown as they are asked for one.
 */
export function secretReaders(firmwareDir: string): Map<string, string[]> {
  const readers = new Map<string, string[]>()
  let bytes = 0
  const walk = (dir: string, depth: number) => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const at = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (depth < 6 && !(depth === 1 && entry.name === "enclose"))
          walk(at, depth + 1)
      } else if (entry.isFile() && CODE.test(entry.name) && bytes < 8_000_000) {
        try {
          const text = fs.readFileSync(at, "utf8")
          bytes += text.length
          const file = path.relative(firmwareDir, at).split(path.sep).join("/")
          for (const name of secretsInCode([text]))
            readers.set(name, [...(readers.get(name) ?? []), file])
        } catch {
          // (gone meanwhile)
        }
      }
    }
  }
  for (const folder of ["src", "include"])
    walk(path.join(firmwareDir, folder), 0)
  // (lib/enclose is Enclose's own: depth 1 under lib is each library's folder)
  walk(path.join(firmwareDir, "lib"), 1)
  return new Map(
    [...readers]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, files]) => [name, files.sort()])
  )
}

/**
 * A USB serial number, where it is a board's own: null where there is none, or where it
 * is one a USB chip gives every board it is on (0001, 1234567890), which would let a
 * secret kept for one board go to others.
 */
export function ownSerial(serial: unknown): string | null {
  if (typeof serial !== "string") return null
  const said = serial.trim()
  if (said.length < 6) return null
  if (/^(.)\1*$/.test(said)) return null
  if (/^0*123456789?0?$/.test(said) || /^(0123456789|1234567890)/.test(said))
    return null
  return said
}

/** The board on a port, as its system lists it: its USB serial number, where it has one. */
export function serialOf(python: string, port: string): Promise<string | null> {
  const script = `
import json, sys
from serial.tools import list_ports
found = None
for one in list_ports.comports():
    if one.device == sys.argv[1]:
        found = {"serial": one.serial_number}
print(json.dumps(found))
`
  return new Promise((resolve, reject) => {
    let out = ""
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(python, ["-I", "-c", script, port], {
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      })
    } catch (error) {
      return reject(error)
    }
    const timer = setTimeout(() => child.kill(), 15_000)
    child.stdout?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => (out += chunk))
    child.on("error", reject)
    child.on("close", () => {
      clearTimeout(timer)
      let found: { serial?: unknown } | null
      try {
        found = JSON.parse(out)
      } catch {
        return reject(new Error("The boards plugged in could not be listed."))
      }
      if (!found)
        return reject(
          new Error(`Nothing is plugged in on ${port}: devices lists what is.`)
        )
      resolve(ownSerial(found.serial))
    })
  })
}

/** What a port is called, as the user knows it: its last part (usbmodem201101, COM3). */
export const portLabel = (port: string) =>
  port.replace(/^.*[\\/]/, "").replace(/^(cu|tty)\./, "")

/** A board's USB serial number, shortened, as the user sees it listed. */
export const serialLabel = (serial: string) =>
  serial.length > 12 ? `…${serial.slice(-8)}` : serial

/** What an agent's tools have of a project's firmware secrets (see firmwareTools). */
export type FirmwareSecrets = {
  unavailable(): string | null
  /** the files of a firmware's code that read a secret, within its folder */
  readers(firmwareDir: string, name: string): string[]
  /** the board on a port: what the user knows it by, and its USB serial number */
  board(port: string): Promise<{ label: string; serial: string | null }>
  keep(
    projectId: string,
    firmware: string,
    name: string,
    value: string,
    board: string | null
  ): void
  /** what is kept for a firmware, and what its code reads that none is kept for */
  list(projectId: string, firmwareDir: string, firmware: string): string
  /** sent to the board on a port: what came of it */
  send(
    projectId: string,
    firmwareDir: string,
    firmware: string,
    port: string
  ): Promise<string>
}

/** The firmware secrets of the app: kept in `store`, sent with PlatformIO's Python. */
export function firmwareSecrets(
  store: Secrets,
  python: () => string | null,
  link: (python: string, port: string) => Promise<SecretLink> = openLink
): FirmwareSecrets {
  const needPython = () => {
    const found = python()
    if (!found)
      throw new Error(
        "PlatformIO is not set up on this computer yet: build the firmware once first (node <kit>/firmware.mjs build)."
      )
    return found
  }
  return {
    unavailable: () => store.unavailable(),
    readers: (firmwareDir, name) => secretReaders(firmwareDir).get(name) ?? [],
    board: async (port) => ({
      label: portLabel(port),
      serial: await serialOf(needPython(), port),
    }),
    keep: (projectId, firmware, name, value, board) =>
      store.keep(projectId, firmware, name, value, board),
    list: (projectId, firmwareDir, firmware) => {
      const kept = store.list(projectId, firmware)
      const read = secretsRead(firmwareDir)
      const all = kept
        .filter((one) => one.board === null)
        .map((one) => one.name)
      const own = kept.filter((one) => one.board !== null)
      const missing = read.filter(
        (name) => !kept.some((one) => one.name === name)
      )
      return [
        all.length
          ? `Kept for every board of ${firmware}: ${all.join(", ")}.`
          : `Nothing is kept for every board of ${firmware}.`,
        ...(own.length
          ? [
              `Kept for one board alone: ${own.map((one) => `${one.name} (the board with USB serial number ${one.board})`).join(", ")}.`,
            ]
          : []),
        read.length
          ? `Its code reads ${read.join(", ")}.`
          : `Its code reads no secrets (enclose::secret("NAME")).`,
        ...(missing.length
          ? [
              `None is kept yet for ${missing.join(", ")}: ask the user for each with ask_secret.`,
            ]
          : []),
        ...(store.unavailable() ? [store.unavailable()!] : []),
      ].join("\n")
    },
    send: async (projectId, firmwareDir, firmware, port) => {
      const unavailable = store.unavailable()
      if (unavailable) throw new Error(unavailable)
      const opened = await link(needPython(), port)
      let sent: SecretsSent
      try {
        sent = await sendSecrets(
          opened,
          firmware,
          store.values(projectId, firmware, opened.serial),
          store.removedFor(projectId, firmware, opened.serial)
        )
      } finally {
        opened.close()
      }
      const kept = new Set(
        store.list(projectId, firmware).map((one) => one.name)
      )
      const missing = secretsRead(firmwareDir).filter((name) => !kept.has(name))
      const list = (names: string[]) => names.join(", ")
      return [
        `Sent ${firmware}'s secrets to the board on ${port}.`,
        ...(sent.set.length ? [`Sent: ${list(sent.set)}.`] : []),
        ...(sent.erased.length
          ? [`Taken off it, as the user took them away: ${list(sent.erased)}.`]
          : []),
        sent.restarted
          ? "Something changed on it, so it restarts now to read them: wait for it before you watch what it says."
          : "It had them all already: nothing changed on it.",
        ...(missing.length
          ? [
              `None is kept yet for ${list(missing)}, which its code reads: ask the user for each with ask_secret, then send them again.`,
            ]
          : []),
      ].join("\n")
    },
  }
}
