// A project's firmware, as the app's own process has it: found in the project's folder,
// with what kit/firmware.mjs found out of each and the versions released (see
// shared/firmware-format.ts). An agent builds, tests, flashes and releases it there with
// that script: the app reads it, and writes only the user's decisions on its flags.
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import type { FirmwareSummary } from "../shared/api"
import {
  codeVersion,
  draftOf,
  compareVersions,
  decided,
  doneSince,
  FIRMWARE_FILES,
  FIRMWARE_FOLDER,
  FIRMWARE_NAME,
  readBuild,
  readConfig,
  readFlags,
  readRelease,
  readTests,
  type Decision,
  type FirmwareConfig,
  type FirmwareDone,
} from "../shared/firmware-format"
import { usbOfHwid } from "../shared/devices-format"
import { writeWhole } from "./atomic"

/** The most a file of the app's in a firmware's folder is read of: none is near it. */
const MOST_BYTES = 2 * 1024 * 1024

/** A JSON file, or null where there is none, or it does not read. */
function readJson(file: string): unknown {
  try {
    if (fs.statSync(file).size > MOST_BYTES) return null
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return null
  }
}

/** The firmware in a folder's firmware/, by name: each folder there with a firmware.json. */
export function findFirmware(root: string): string[] {
  let names: string[]
  try {
    names = fs.readdirSync(path.join(root, FIRMWARE_FOLDER))
  } catch {
    return []
  }
  return names
    .filter((name) => FIRMWARE_NAME.test(name))
    .filter((name) =>
      fs.existsSync(
        path.join(root, FIRMWARE_FOLDER, name, FIRMWARE_FILES.config)
      )
    )
    .sort()
}

/** The releases a firmware has, oldest first. */
function releasesOf(dir: string) {
  let names: string[]
  try {
    names = fs.readdirSync(path.join(dir, FIRMWARE_FILES.releases))
  } catch {
    return []
  }
  return names
    .map((name) =>
      readRelease(
        readJson(path.join(dir, FIRMWARE_FILES.releases, name, "manifest.json"))
      )
    )
    .filter((one) => one !== null)
    .sort((a, b) => compareVersions(a.version, b.version))
}

/**
 * The files a firmware is built from, within its folder, with when each was written and
 * how big it is: as kit/firmware.mjs lists them (`sourceFiles`), which the two must agree
 * on for the app to tell a draft from a release.
 */
function sourceFiles(dir: string): { file: string; stamp: string }[] {
  const files: { file: string; stamp: string }[] = []
  const add = (file: string) => {
    try {
      const stat = fs.statSync(path.join(dir, file))
      if (stat.isFile())
        files.push({ file, stamp: `${stat.mtimeMs}:${stat.size}` })
    } catch {
      // (gone since it was listed)
    }
  }
  const walk = (at: string) => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(path.join(dir, at), { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue
      const relative = `${at}/${entry.name}`
      if (entry.isDirectory()) walk(relative)
      else if (entry.isFile()) add(relative)
    }
  }
  for (const folder of ["src", "include", "lib", "boards"]) walk(folder)
  for (const file of ["platformio.ini", "partitions.csv", "sdkconfig.defaults"])
    add(file)
  return files.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
}

/**
 * When a firmware was last worked on (ms): the latest any file of its code or its tests
 * (test/, and bench/ for the board) was written, or anything in build/, where the app's
 * script writes what it finds and what PlatformIO says as it goes. Null where there is
 * none of them.
 */
function touched(dir: string): number | null {
  let latest: number | null = null
  const take = (file: string) => {
    try {
      const at = fs.statSync(file).mtimeMs
      if (latest === null || at > latest) latest = at
    } catch {
      // (gone since it was listed)
    }
  }
  const walk = (at: string, deep: boolean) => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(at, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue
      const full = path.join(at, entry.name)
      if (entry.isFile()) take(full)
      else if (deep && entry.isDirectory()) walk(full, deep)
    }
  }
  for (const folder of ["src", "include", "lib", "boards", "test", "bench"])
    walk(path.join(dir, folder), true)
  // (only what the script writes at the top of build/: not a draft kept aside in it)
  walk(path.join(dir, "build"), false)
  take(path.join(dir, "platformio.ini"))
  return latest
}

/** The hash last made of each firmware's source, and what it was made of. */
const hashed = new Map<string, { of: string; hash: string }>()

/**
 * What a firmware is built from, as one hash: the same as kit/firmware.mjs makes of it
 * (`sourceHash`). Made again only when a file of it was written since.
 */
export function sourceHash(dir: string): string {
  const files = sourceFiles(dir)
  const of = files.map((one) => `${one.file}:${one.stamp}`).join("\n")
  const had = hashed.get(dir)
  if (had?.of === of) return had.hash
  const hash = createHash("sha256")
  for (const { file } of files) {
    hash.update(`${file}\0`)
    try {
      hash.update(fs.readFileSync(path.join(dir, file)))
    } catch {
      // (gone since it was listed)
    }
    hash.update("\0")
  }
  const made = hash.digest("hex")
  hashed.set(dir, { of, hash: made })
  return made
}

/**
 * The kinds of board the app's script has written to in a folder's firmware, each by who
 * made its USB port and what it is ("303a:1001"): what a board plugged in may be asked
 * what it runs for (see electron/devices.ts).
 */
export function writtenKinds(root: string): string[] {
  return findFirmware(root).flatMap((name) => {
    const flashed = readJson(
      path.join(root, FIRMWARE_FOLDER, name, FIRMWARE_FILES.flashed)
    ) as { flashes?: unknown } | null
    return (Array.isArray(flashed?.flashes) ? flashed.flashes : []).flatMap(
      (one: unknown) => {
        const kind = usbOfHwid((one as { hwid?: unknown } | null)?.hwid)?.kind
        return kind ? [kind] : []
      }
    )
  })
}

/** One time a firmware was written to a board, as the app's script wrote it down. */
type Flash = {
  at: string
  port: string
  version: string
  usb: string | null
  /** the hash of the code it was built from, where that was written down */
  hash: string | null
}

/**
 * The times a firmware was written to a board that went through (one that failed left
 * the board as it was), as a folder of it has them written down: none where it has none.
 */
function flashesAt(dir: string): Flash[] {
  const flashed = readJson(path.join(dir, FIRMWARE_FILES.flashed)) as {
    flashes?: unknown
  } | null
  return (Array.isArray(flashed?.flashes) ? flashed.flashes : [])
    .filter(
      (one): one is Record<string, unknown> =>
        typeof one === "object" &&
        one !== null &&
        (one as { ok?: unknown }).ok !== false &&
        typeof (one as { version?: unknown }).version === "string"
    )
    .map((one) => ({
      at: String(one.at ?? ""),
      port: String(one.port ?? ""),
      version: one.version as string,
      usb: usbOfHwid(one.hwid)?.key ?? null,
      hash: typeof one.sourceHash === "string" ? one.sourceHash : null,
    }))
}

/**
 * A folder's firmware as the app has it, each with how it stands.
 *
 * What was written to a board is true of the board, whichever version of the project
 * the folder is just now: so it is read from the folder as each other conversation left
 * it too (`elsewhere`, see versions.ts), all of it together, oldest first. And a draft
 * that was written to a board counts as the release that was since made of the very
 * same code: it is that release the board runs, in all but name.
 */
export function firmwareIn(
  root: string,
  elsewhere: readonly string[] = []
): FirmwareSummary[] {
  return findFirmware(root).map((name): FirmwareSummary => {
    const dir = path.join(root, FIRMWARE_FOLDER, name)
    let trouble: string | null = null
    let config: FirmwareConfig = UNREAD
    try {
      config = readConfig(readJson(path.join(dir, FIRMWARE_FILES.config)))
    } catch (error) {
      trouble = error instanceof Error ? error.message : String(error)
    }
    const build = readBuild(readJson(path.join(dir, FIRMWARE_FILES.build)))
    const tests = readTests(readJson(path.join(dir, FIRMWARE_FILES.tests)))
    const releases = releasesOf(dir)
    const here = flashesAt(dir)
    const seen = new Set(here.map((one) => `${one.at}\n${one.port}`))
    const flashes = [
      ...here,
      ...elsewhere
        .flatMap((other) => flashesAt(path.join(other, FIRMWARE_FOLDER, name)))
        .filter((one) => {
          const key = `${one.at}\n${one.port}`
          return !seen.has(key) && !!seen.add(key)
        }),
    ]
      // (by when: the others go among the folder's own)
      .map((one, index) => ({ one, index }))
      .sort((a, b) => a.one.at.localeCompare(b.one.at) || a.index - b.index)
      .map(({ one }) => {
        const release =
          draftOf(one.version) !== null && one.hash !== null
            ? releases.findLast((made) => made.sourceHash === one.hash)
            : undefined
        return release ? { ...one, version: release.version } : one
      })
    const last = flashes.at(-1)
    return {
      name,
      version: config.version,
      now: trouble
        ? null
        : codeVersion(config.version, sourceHash(dir), releases),
      board: config.board,
      imported: config.imported,
      build,
      tests,
      flags: readFlags(readJson(path.join(dir, FIRMWARE_FILES.flags))),
      releases,
      flashed: last
        ? { at: last.at, port: last.port, version: last.version, ok: true }
        : null,
      flashes: flashes.map(({ at, version, port, usb }) => ({
        at,
        version,
        port,
        usb,
      })),
      touched: touched(dir),
      trouble,
    }
  })
}

/** What a firmware is taken to be whose firmware.json does not read. */
const UNREAD: FirmwareConfig = {
  version: "0.0.0",
  env: "device",
  board: null,
  imported: null,
}

/**
 * Write down what the user decided of one of a firmware's flags: whether it was, or why
 * not. What else flags.json says is kept as it is.
 */
export function decideFlag(
  root: string,
  firmware: string,
  id: string,
  decision: Decision,
  now = new Date()
): { ok: true } | { ok: false; why: string } {
  if (!FIRMWARE_NAME.test(firmware))
    return { ok: false, why: "There is no such firmware." }
  const file = path.join(root, FIRMWARE_FOLDER, firmware, FIRMWARE_FILES.flags)
  const next = decided(readJson(file), id, decision, now)
  if (!next.ok) return next
  writeWhole(file, `${JSON.stringify(next.written, null, 2)}\n`)
  return { ok: true }
}

/**
 * What kit/firmware.mjs did in a folder's firmware after a time (ms), all of it: what the
 * app counts of a turn's work on it.
 */
export function firmwareDoneSince(root: string, since: number): FirmwareDone[] {
  return findFirmware(root).flatMap((name) => {
    const file = path.join(root, FIRMWARE_FOLDER, name, FIRMWARE_FILES.log)
    try {
      // (only its end: it is written to a line at a time, and only grows)
      const size = fs.statSync(file).size
      const from = Math.max(0, size - 256 * 1024)
      const fd = fs.openSync(file, "r")
      try {
        const bytes = Buffer.alloc(size - from)
        fs.readSync(fd, bytes, 0, bytes.length, from)
        return doneSince(bytes.toString("utf8"), since)
      } finally {
        fs.closeSync(fd)
      }
    } catch {
      return []
    }
  })
}

/**
 * How much of a turn's work was on the firmware, counted: how many builds, and how many
 * of them failed, test runs, flashes, releases, drafts given up, flags raised and firmware
 * brought in.
 * Null where there was none.
 */
export function firmwareCounted(done: FirmwareDone[]) {
  if (done.length === 0) return null
  const of = (action: string) => done.filter((one) => one.action === action)
  return {
    builds: of("build").length,
    failed: of("build").filter((one) => !one.ok).length,
    tests: of("test").length,
    checks: of("check").length,
    flashes: of("flash").length,
    monitors: of("monitor").length,
    releases: of("release").length,
    discards: of("discard").length,
    flags: of("flag").length,
    imported: of("import").length,
  }
}
