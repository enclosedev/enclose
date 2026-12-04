// A project's firmware: the code that runs on the chips of its circuit boards. It is kept
// in a folder at the top of the project, a folder to each chip it programs
// (`firmware/main`), each a PlatformIO project, and built, tested, flashed and released
// there by the app's kit/firmware.mjs, which an agent runs. Beside the code each has a
// few small files of the app's: what it is and which board it is for (firmware.json),
// the changes its board needs, for the user to decide (flags.json), and its changelog;
// and what kit/firmware.mjs found out, in its build/ folder, and the versions released,
// in releases/. The app only reads them, but for the user's decisions on the flags.
//
// kit/firmware.md says how one is made and ported, and is what an agent reads before it
// works on one.

/** The folder at the top of a project that its firmware is in. */
export const FIRMWARE_FOLDER = "firmware"

/** What a firmware's folder may be called. */
export const FIRMWARE_NAME = /^[a-z0-9][a-z0-9-]*$/

/** The files in a firmware's folder that the app reads, within it. */
export const FIRMWARE_FILES = {
  config: "firmware.json",
  flags: "flags.json",
  changelog: "CHANGELOG.md",
  build: "build/build.json",
  tests: "build/tests.json",
  check: "build/check.json",
  flashed: "build/flashed.json",
  pins: "build/pins.json",
  imported: "build/import.json",
  log: "build/log.jsonl",
  releases: "releases",
} as const

/** How bad a change the board needs is: it will not work, it may not, it would be better. */
export const SEVERITIES = ["breaks", "risky", "nice"] as const
export type Severity = (typeof SEVERITIES)[number]

/** What the user may decide of one: change the board, get round it in firmware, leave it. */
export const DECISIONS = ["board", "firmware", "leave"] as const
export type Decision = (typeof DECISIONS)[number]

/**
 * How short what is said of a flag is kept, as kit/firmware.mjs keeps it: it is read in
 * a glance, or not at all.
 */
export const FLAG_LIMITS = { titleWords: 6, title: 48, why: 100, fix: 40 }

/** What kind of firmware one brought in was, as kit/firmware.mjs found it. */
export type ImportKind =
  | "platformio"
  | "arduino"
  | "esp-idf"
  | "zephyr"
  | "pico-sdk"
  | "stm32cube"
  | "cmake"
  | "make"
  | "unknown"

/** A firmware's own settings, as its firmware.json says them. */
export type FirmwareConfig = {
  /** the version last released: 0.0.0 before the first */
  version: string
  /** the PlatformIO environment built for the chip itself */
  env: string
  /** the board it runs on: its file in pcb/, the chip on it, and the board's revision */
  board: { file: string; chip: string; revision: string | null } | null
  /** where it was brought in from, and what it was, where it was not begun here */
  imported: { from: string; kind: ImportKind; at: string } | null
}

/** A change the board needs, said in a few words, for the user to decide. */
export type FirmwareFlag = {
  id: string
  title: string
  /** one line: what goes wrong */
  why: string
  severity: Severity
  /** the change on the board, in a few words */
  board: string
  /** the way round it in firmware, in a few words: null where there is none */
  firmware: string | null
  /** the chip's pin it is of, where it is of one */
  pin: string | null
  decision: Decision | null
  /** what was decided has been carried out */
  done: boolean
  raised: string
  decided: string | null
}

/** How much of the chip a build takes: bytes used, of so many. */
export type Use = { used: number; total: number }

/** What came of a firmware's last build, as kit/firmware.mjs wrote it down. */
export type FirmwareBuild = {
  at: string
  ok: boolean
  env: string
  version: string
  sourceHash: string
  /** the board's revision it was built for, where it runs on a board that has one */
  revision: string | null
  ram: Use | null
  flash: Use | null
  errors: { file: string | null; line: number | null; message: string }[]
  warnings: number
}

/** What came of a firmware's tests, last run. */
export type FirmwareTests = {
  at: string
  ok: boolean
  passed: number
  failed: number
  sourceHash: string
}

/** A version of a firmware made to keep, as its manifest says. */
export type FirmwareRelease = {
  version: string
  at: string
  sourceHash: string
  /** the board revisions it runs on */
  compatible: string[]
  files: { name: string; size: number; sha256: string }[]
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null
const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0
const usage = (value: unknown): Use | null =>
  isObject(value) &&
  typeof value.used === "number" &&
  typeof value.total === "number" &&
  value.total > 0
    ? { used: value.used, total: value.total }
    : null

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/

/** Whether a version is one by Semantic Versioning: 1.4.0, 2.0.0-rc.1. */
export const isVersion = (value: unknown): value is string =>
  typeof value === "string" && SEMVER.test(value)

/** A firmware's settings from its firmware.json: throws where it is not one. */
export function readConfig(written: unknown): FirmwareConfig {
  if (!isObject(written)) throw new Error("firmware.json is an object.")
  const board = isObject(written.board) ? written.board : null
  const imported = isObject(written.imported) ? written.imported : null
  return {
    version: isVersion(written.version) ? written.version : "0.0.0",
    env: text(written.env) ?? "device",
    board:
      board && text(board.file) && text(board.chip)
        ? {
            file: text(board.file)!,
            chip: text(board.chip)!,
            revision: text(board.revision),
          }
        : null,
    imported:
      imported && text(imported.from)
        ? {
            from: text(imported.from)!,
            kind: (text(imported.kind) ?? "unknown") as ImportKind,
            at: text(imported.at) ?? "",
          }
        : null,
  }
}

/** What is wrong with what a flag says, for it to be read in a glance: nothing, where it is fine. */
export function flagProblems(flag: {
  title?: unknown
  why?: unknown
  severity?: unknown
  board?: unknown
  firmware?: unknown
}): string[] {
  const problems: string[] = []
  const title = String(flag.title ?? "").trim()
  if (!title) problems.push("It needs a title.")
  else {
    if (title.split(/\s+/).length > FLAG_LIMITS.titleWords)
      problems.push(`The title is ${FLAG_LIMITS.titleWords} words at most.`)
    if (title.length > FLAG_LIMITS.title)
      problems.push(`The title is ${FLAG_LIMITS.title} characters at most.`)
  }
  const why = String(flag.why ?? "").trim()
  if (!why) problems.push("It needs a why: one line, what goes wrong.")
  else if (why.length > FLAG_LIMITS.why)
    problems.push(`The why is one line, ${FLAG_LIMITS.why} characters at most.`)
  if (!SEVERITIES.includes(flag.severity as Severity))
    problems.push(`Its severity is one of ${SEVERITIES.join(", ")}.`)
  const board = String(flag.board ?? "").trim()
  if (!board) problems.push("It needs the change on the board, in a few words.")
  else if (board.length > FLAG_LIMITS.fix)
    problems.push(
      `The change on the board is ${FLAG_LIMITS.fix} characters at most.`
    )
  if (flag.firmware != null && String(flag.firmware).length > FLAG_LIMITS.fix)
    problems.push(
      `The way round it in firmware is ${FLAG_LIMITS.fix} characters at most.`
    )
  return problems
}

/**
 * A firmware's flags from its flags.json: each that reads as one, in the order they were
 * raised. One that says too much is left out, as one that does not read: kit/firmware.mjs
 * raises none such.
 */
export function readFlags(written: unknown): FirmwareFlag[] {
  const list =
    isObject(written) && Array.isArray(written.flags) ? written.flags : []
  const flags: FirmwareFlag[] = []
  for (const one of list) {
    if (!isObject(one) || !text(one.id)) continue
    if (flagProblems(one).length > 0) continue
    const decision = DECISIONS.includes(one.decision as Decision)
      ? (one.decision as Decision)
      : null
    flags.push({
      id: text(one.id)!,
      title: text(one.title)!,
      why: text(one.why)!,
      severity: one.severity as Severity,
      board: text(one.board)!,
      firmware: text(one.firmware),
      pin: text(one.pin),
      decision,
      done: decision !== null && one.done === true,
      raised: text(one.raised) ?? "",
      decided: decision ? text(one.decided) : null,
    })
  }
  return flags
}

/**
 * Flags with one decided by the user, as flags.json is to have them: or why it cannot be.
 * A flag left as it is is done with; one changed on the board or in firmware is done once
 * the agent has carried that out. A decision can be changed until then.
 */
export function decided(
  written: unknown,
  id: string,
  decision: Decision,
  now: Date
): { ok: true; written: Json } | { ok: false; why: string } {
  if (!isObject(written) || !Array.isArray(written.flags))
    return { ok: false, why: "There are no flags." }
  const flag = written.flags.find(
    (one): one is Json => isObject(one) && one.id === id
  )
  if (!flag) return { ok: false, why: "There is no such flag." }
  if (!DECISIONS.includes(decision))
    return { ok: false, why: "That is not a decision." }
  if (decision === "firmware" && !text(flag.firmware))
    return { ok: false, why: "It has no way round it in firmware." }
  if (flag.done === true && flag.decision !== "leave")
    return { ok: false, why: "What was decided has been carried out." }
  return {
    ok: true,
    written: {
      ...written,
      flags: written.flags.map((one) =>
        one === flag
          ? {
              ...flag,
              decision,
              decided: now.toISOString(),
              done: decision === "leave",
            }
          : one
      ),
    },
  }
}

/** A firmware's last build, from build/build.json: null where it does not read as one. */
export function readBuild(written: unknown): FirmwareBuild | null {
  if (!isObject(written) || typeof written.ok !== "boolean") return null
  return {
    at: text(written.at) ?? "",
    ok: written.ok,
    env: text(written.env) ?? "",
    version: text(written.version) ?? "",
    sourceHash: text(written.sourceHash) ?? "",
    revision: text(written.revision),
    ram: usage(written.ram),
    flash: usage(written.flash),
    errors: (Array.isArray(written.errors) ? written.errors : [])
      .filter(isObject)
      .map((one) => ({
        file: text(one.file),
        line: typeof one.line === "number" ? one.line : null,
        message: text(one.message) ?? "",
      })),
    warnings: count(written.warnings),
  }
}

/** A firmware's tests as last run, from build/tests.json: null where it does not read. */
export function readTests(written: unknown): FirmwareTests | null {
  if (!isObject(written) || typeof written.ok !== "boolean") return null
  return {
    at: text(written.at) ?? "",
    ok: written.ok,
    passed: count(written.passed),
    failed: count(written.failed) + count(written.errored),
    sourceHash: text(written.sourceHash) ?? "",
  }
}

/** A release from its manifest: null where it does not read as one. */
export function readRelease(written: unknown): FirmwareRelease | null {
  if (!isObject(written) || !isVersion(written.version)) return null
  return {
    version: written.version,
    at: text(written.at) ?? "",
    sourceHash: text(written.sourceHash) ?? "",
    compatible: (Array.isArray(written.compatible) ? written.compatible : [])
      .map(text)
      .filter((one): one is string => one !== null),
    files: (Array.isArray(written.files) ? written.files : [])
      .filter(isObject)
      .filter((one) => text(one.name) && text(one.sha256))
      .map((one) => ({
        name: text(one.name)!,
        size: count(one.size),
        sha256: text(one.sha256)!,
      })),
  }
}

/** Which comes first of two versions, by Semantic Versioning: <0, 0 or >0. */
export function compareVersions(a: string, b: string): number {
  const x = SEMVER.exec(a) ?? []
  const y = SEMVER.exec(b) ?? []
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i] ?? 0) - Number(y[i] ?? 0)
    if (d !== 0) return d
  }
  if (!x[4] !== !y[4]) return x[4] ? -1 : 1
  return (x[4] ?? "").localeCompare(y[4] ?? "", "en", { numeric: true })
}

/** The version after one, a patch on: what a draft is taken to be on the way to. */
export function nextVersion(version: string): string {
  const [, major, minor, patch] = SEMVER.exec(version) ?? [null, 0, 0, 0]
  return `${major}.${minor}.${Number(patch) + 1}`
}

/**
 * What a firmware's code is called as it is (as kit/firmware.mjs calls a build of it):
 * by the release it was made into, where it is as that was built from; and otherwise a
 * draft of the version after the last release, with what it is of
 * ("1.4.1-dev+3f2a9c1b").
 */
export function codeVersion(
  version: string,
  hash: string,
  releases: FirmwareRelease[]
): string {
  const same = releases.findLast((release) => release.sourceHash === hash)
  if (same) return same.version
  return `${nextVersion(version)}-dev+${hash.slice(0, 8)}`
}

/**
 * The version a build is a draft of ("1.4.1", of 1.4.1-dev+3f2a9c1b): null where it is a
 * release's. A draft is the code as it is being worked on, since the last release.
 */
export function draftOf(version: string): string | null {
  return /^(\d+\.\d+\.\d+)-dev\+[0-9a-f]+$/.exec(version)?.[1] ?? null
}

/** What a firmware's release is tagged as, in the project's history. */
export const releaseTag = (firmware: string, version: string) =>
  `${FIRMWARE_FOLDER}/${firmware}/v${version}`

/**
 * The releases a commit adds, from the files it holds, each as git has it changed
 * ("A\tfirmware/main/releases/1.2.0/manifest.json"): a release is made when its manifest
 * is, which kit/firmware.mjs writes last.
 */
export function releasesIn(
  files: string[]
): { firmware: string; version: string }[] {
  const found: { firmware: string; version: string }[] = []
  for (const line of files) {
    const [status, file] = line.split("\t")
    if (!status?.startsWith("A") || !file) continue
    const parts = file.split("/")
    if (
      parts.length === 5 &&
      parts[0] === FIRMWARE_FOLDER &&
      FIRMWARE_NAME.test(parts[1]) &&
      parts[2] === "releases" &&
      isVersion(parts[3]) &&
      !parts[3].includes("+") &&
      parts[4] === "manifest.json"
    )
      found.push({ firmware: parts[1], version: parts[3] })
  }
  return found
}

/** One thing kit/firmware.mjs did, as build/log.jsonl has it. */
export type FirmwareDone = {
  at: number
  action: string
  ok: boolean
  /** of a flag decided ("decide"): what the user decided, as kit/firmware.mjs logs it */
  decision?: string
}

/** What kit/firmware.mjs did after a time (ms), from build/log.jsonl. */
export function doneSince(log: string, since: number): FirmwareDone[] {
  const done: FirmwareDone[] = []
  for (const line of log.split("\n")) {
    if (!line.trim()) continue
    try {
      const one: unknown = JSON.parse(line)
      if (!isObject(one) || !text(one.action)) continue
      const at = Date.parse(String(one.at))
      if (!Number.isFinite(at) || at <= since) continue
      const decision = text(one.decision)
      done.push({
        at,
        action: text(one.action)!,
        ok: one.ok !== false,
        ...(decision ? { decision } : {}),
      })
    } catch {
      // (a line half written)
    }
  }
  return done
}
