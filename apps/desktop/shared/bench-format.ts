// A firmware's tests for the board it runs on: what the Test card beside a board that is
// plugged in lists, each to be run with a press, and what it shows of the run. Watch is
// every board's: what the board says, as it says it. The others are the agent's, each a
// file in the firmware's bench/ (see kit/firmware.md):
//
//   firmware/talk-speaker/bench/led.json
//   { "name": "Cycle the LED", "about": "Red, green, then blue, a second each.",
//     "send": ["led cycle"], "until": "led: done", "seconds": 10 }
//
// A test talks to the board (`send`, then what it says until `until`, or for so long), or
// runs a script of its own on this computer (`run`), with what the board says beside
// what the script does where it does not use the port itself (`watch`).

/** Where a firmware's tests are, in its folder. */
export const BENCH_FOLDER = "bench"
/** A test's file, by its id: lower case, digits and dashes. */
export const BENCH_FILE = /^([a-z0-9][a-z0-9-]{0,39})\.json$/
/** How many tests a firmware may have shown, and how long a file of one may be. */
export const MOST_BENCH_TESTS = 24
export const MOST_BENCH_BYTES = 16_000
/** The longest a test may run, and how long one runs that does not say, s. */
export const MOST_SECONDS = 600
export const BOARD_SECONDS = 10
export const SCRIPT_SECONDS = 60
/** How long its name and what it does may be. */
export const MOST_NAME = 40
export const MOST_ABOUT = 200
/** The id of what every board has: what it says, for as long as it is watched. */
export const WATCH = "watch"

export type BenchTest = {
  /** its file's name, without .json; or "watch" */
  id: string
  /** what the list calls it: "Cycle the LED" */
  name: string
  /** what it does, in a line */
  about: string
  /** what it is: what the board says, a talk with the board, or a script on this computer */
  kind: "watch" | "board" | "script"
  /** the lines written to the board when it begins, in turn */
  send: string[]
  /** words in a line of the board's that end it, done: null for none */
  until: string | null
  /** how long it runs at most, s: null for as long as it is let (Watch) */
  seconds: number | null
  /**
   * the script: the command and its words, run in the firmware's bench/ ("{python}" is
   * PlatformIO's own Python, which has pyserial; "{port}" the board's port)
   */
  run: string[] | null
  /** whether what the board says is shown beside what the script does */
  watch: boolean
  /** what is wrong with its file, where something is: it is listed, and cannot be run */
  trouble: string | null
}

/** Every board's own: what it says, as it says it. */
export const WATCHING: BenchTest = {
  id: WATCH,
  name: "Watch",
  about: "What the board says, as it says it",
  kind: "watch",
  send: [],
  until: null,
  seconds: null,
  run: null,
  watch: true,
  trouble: null,
}

/** A test as its file has it, read: what is wrong with it, where something is. */
export function readTest(id: string, given: unknown): BenchTest {
  const one = (
    given && typeof given === "object" && !Array.isArray(given) ? given : {}
  ) as Record<string, unknown>
  const text = (value: unknown) =>
    typeof value === "string" ? value.replace(/\s+/g, " ").trim() : ""
  const name = text(one.name).slice(0, MOST_NAME) || id
  const about = text(one.about).slice(0, MOST_ABOUT)
  const wrong: string[] = []
  const strings = (value: unknown, called: string): string[] => {
    if (value === undefined) return []
    if (
      !Array.isArray(value) ||
      !value.every((line) => typeof line === "string")
    ) {
      wrong.push(`${called} is to be a list of words`)
      return []
    }
    return value as string[]
  }
  const send = strings(one.send, "send").map((line) =>
    line.replace(/[\r\n]+/g, " ")
  )
  const run = one.run === undefined ? null : strings(one.run, "run")
  const until = text(one.until) || null
  if (!text(one.name)) wrong.push("it has no name")
  if (!about) wrong.push("it does not say what it does (about)")
  if (run !== null && one.send !== undefined)
    wrong.push("it both sends to the board and runs a script: one or the other")
  if (run !== null && run.length === 0) wrong.push("run names no command")
  // (what a test runs is kept in bench/, where the user is asked again of any change)
  if (run?.some((word) => word.split(/[\\/]/).includes("..")))
    wrong.push(
      "a word of run goes outside bench/ (..): keep what a test runs in bench/"
    )
  if (run === null && send.length === 0 && !until)
    wrong.push(
      "it neither sends the board anything nor waits for it to say anything"
    )
  let seconds = run === null ? BOARD_SECONDS : SCRIPT_SECONDS
  if (one.seconds !== undefined) {
    if (
      typeof one.seconds !== "number" ||
      !Number.isFinite(one.seconds) ||
      one.seconds <= 0 ||
      one.seconds > MOST_SECONDS
    )
      wrong.push(`seconds is to be a number from 1 to ${MOST_SECONDS}`)
    else seconds = one.seconds
  }
  if (one.watch !== undefined && typeof one.watch !== "boolean")
    wrong.push("watch is to be true or false")
  return {
    id,
    name,
    about,
    kind: run === null ? "board" : "script",
    send,
    until,
    seconds,
    run,
    watch: run === null ? true : one.watch !== false,
    trouble: wrong.length > 0 ? `${capital(wrong.join("; "))}.` : null,
  }
}

const capital = (said: string) => said.charAt(0).toUpperCase() + said.slice(1)

/** A line of a run: said by the board, by the test's script, or by the app of the run. */
export type BenchLine = {
  /** when, ms */
  at: number
  from: "board" | "test" | "app"
  text: string
}

/** How a run ended, as the app says it: done, out of time, stopped, or it failed. */
export type BenchEnd = {
  how: "done" | "timeout" | "stopped" | "failed"
  said: string
}

/** What a run of a test on a board is known by: its project, and the firmware. */
export const benchKey = (project: string, firmware: string) =>
  `${project}\n${firmware}`

/** How much of a run is put with a message, at most, in characters. */
export const MOST_SHARED = 8000

/**
 * A run as it goes with a message to the agent: each line with how long after the start
 * it came and who said it, the last of them where they are many.
 */
export function sharedRun(lines: BenchLine[]): string {
  const start = lines[0]?.at ?? 0
  const written = lines.map(
    (line) =>
      `${((line.at - start) / 1000).toFixed(1).padStart(6)}s ${line.from.padEnd(5)} ${line.text}`
  )
  let kept = written.length
  let size = 0
  while (kept > 0 && size + written[kept - 1].length + 1 <= MOST_SHARED - 80) {
    size += written[kept - 1].length + 1
    kept--
  }
  const left = kept
  return [
    ...(left > 0
      ? [`(${left} earlier ${left === 1 ? "line" : "lines"} left out)`]
      : []),
    ...written.slice(left),
  ].join("\n")
}
