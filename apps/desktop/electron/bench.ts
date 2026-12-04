// The tests of a firmware run on the board plugged in, from the Test card beside it on
// the project map (see shared/bench-format.ts). What the board says is read, and what a
// test sends it written, by a small Python script run with PlatformIO's own Python, as
// the boards plugged in are watched (electron/devices.ts): pyserial comes with it. A
// test's own script is run as it says, in the firmware's bench/, once the user has let
// it: it is code the agent wrote, run on this computer, and asked of again whenever it
// changes.
//
// One run at a time on a board: its port is the run's while it goes, and the boards
// watched are not asked meanwhile. And none while an agent is at work: it may be writing
// to the board, which wants the port to itself. A run going when one begins is stopped.
import { spawn, type ChildProcess } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import type { BenchStarted } from "../shared/api"
import {
  BENCH_FILE,
  BENCH_FOLDER,
  MOST_BENCH_BYTES,
  MOST_BENCH_TESTS,
  WATCH,
  WATCHING,
  readTest,
  type BenchEnd,
  type BenchLine,
  type BenchTest,
} from "../shared/bench-format"
import { findPython } from "./devices"
import { cleanEnv, locate } from "./providers"

/** A firmware's tests, as its bench/ has them: in the order of their files' names. */
export function benchIn(firmwareDir: string): BenchTest[] {
  const folder = path.join(firmwareDir, BENCH_FOLDER)
  let names: string[]
  try {
    names = fs.readdirSync(folder)
  } catch {
    return []
  }
  return names
    .flatMap((name) => {
      const id = BENCH_FILE.exec(name)?.[1]
      return id && id !== WATCH ? [{ id, name }] : []
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, MOST_BENCH_TESTS)
    .flatMap(({ id, name }) => {
      const file = path.join(folder, name)
      try {
        if (fs.statSync(file).size > MOST_BENCH_BYTES)
          return [
            {
              ...readTest(id, { name: id }),
              trouble: "Its file is too long to be a test.",
            },
          ]
        const text = fs.readFileSync(file, "utf8")
        try {
          return [readTest(id, JSON.parse(text))]
        } catch {
          return [
            {
              ...readTest(id, { name: id }),
              trouble: "Its file is not JSON that reads.",
            },
          ]
        }
      } catch {
        return []
      }
    })
}

/**
 * When a firmware's tests were last written (ms): the latest of its bench/ files, or of
 * the folder itself, which a file taken out of it changes. Null where it has none.
 */
export function benchTouched(firmwareDir: string): number | null {
  const folder = path.join(firmwareDir, BENCH_FOLDER)
  let latest: number | null = null
  try {
    latest = fs.statSync(folder).mtimeMs
    for (const name of fs.readdirSync(folder))
      if (BENCH_FILE.test(name))
        latest = Math.max(latest, fs.statSync(path.join(folder, name)).mtimeMs)
  } catch {
    // (none, or gone while it was read)
  }
  return latest
}

/** The most files of bench/ that are read for its hash: past that, it is too much to run. */
const MOST_HASHED_FILES = 400
/** And the most bytes. */
const MOST_HASHED_BYTES = 32_000_000

/**
 * What a script test is, to be let run: every file of bench/, at any depth, as they are
 * written, and where the firmware is. Anything in it changed is asked of again: a
 * script's helpers, what it reads, a test beside it. Null where bench/ is too big to be
 * read whole, which is not run.
 */
export function scriptHash(firmwareDir: string): string | null {
  const folder = path.join(firmwareDir, BENCH_FOLDER)
  const files: string[] = []
  const walk = (at: string) => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(path.join(folder, at), { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const relative = at ? `${at}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(relative)
      // (a link is followed by what reads it, and is what it points at: read as that)
      else if (entry.isFile() || entry.isSymbolicLink()) files.push(relative)
    }
  }
  walk("")
  if (files.length > MOST_HASHED_FILES) return null
  files.sort()
  const hash = createHash("sha256")
  hash.update(path.resolve(firmwareDir))
  let bytes = 0
  for (const relative of files) {
    hash.update(`\n${relative}\n`)
    try {
      const file = path.join(folder, relative)
      const real = fs.realpathSync(file)
      if (real !== path.resolve(file)) hash.update(`-> ${real}\n`)
      const read = fs.readFileSync(file)
      bytes += read.length
      if (bytes > MOST_HASHED_BYTES) return null
      hash.update(read)
    } catch {
      hash.update("(unread)")
    }
  }
  return hash.digest("hex")
}

/** The script that holds a board's port while a run goes: a line of JSON at a time. */
const SERIAL = `
import json, sys, threading, time
import serial

port, baud = sys.argv[1], int(sys.argv[2])
over = threading.Event()
waiting = []
lock = threading.Lock()

def hear():
    for raw in sys.stdin:
        try:
            one = json.loads(raw)
        except ValueError:
            continue
        if isinstance(one, dict) and isinstance(one.get("send"), str):
            with lock:
                waiting.append(one["send"])
    over.set()

def say(what):
    sys.stdout.write(json.dumps(what) + "\\n")
    sys.stdout.flush()

threading.Thread(target=hear, daemon=True).start()
kept = b""
lost = None
while not over.is_set():
    s = serial.Serial()
    s.port = port
    s.baudrate = baud
    s.timeout = 0.1
    s.write_timeout = 0.5
    # (as Espressif's own monitor has them, which restarts none of their chips)
    s.dtr = True
    s.rts = False
    try:
        s.open()
    except Exception as failed:
        if lost is None:
            lost = str(failed)
            say({"lost": lost})
        time.sleep(0.3)
        continue
    say({"open": True})
    lost = None
    heard = time.time()
    try:
        while not over.is_set():
            with lock:
                sending = list(waiting)
                waiting[:] = []
            for line in sending:
                s.write((line + "\\n").encode("utf-8"))
            got = s.read(4096)
            if got:
                heard = time.time()
                kept += got
                *lines, kept = kept.split(b"\\n")
                for line in lines:
                    say({"line": line.rstrip(b"\\r").decode("utf-8", "replace")})
            # (what is said without a line end, once the board has stopped a while)
            if kept and (time.time() - heard > 0.5 or len(kept) > 4096):
                say({"line": kept.rstrip(b"\\r").decode("utf-8", "replace")})
                kept = b""
    except Exception as failed:
        lost = str(failed)
        say({"lost": lost})
    finally:
        try:
            s.dtr = False
        except Exception:
            pass
        try:
            s.close()
        except Exception:
            pass
`

/** What holds the port: lines to the board in, what it says out, its end. */
export type Holder = {
  send(line: string): void
  onSaid(
    listener: (said: { open?: true; line?: string; lost?: string }) => void
  ): void
  onEnd(listener: () => void): void
  stop(): void
}

/** The script above, run with a Python, on a port: null where it could not be started. */
function hold(python: string, port: string, baud: number): Holder | null {
  try {
    const child = spawn(python, ["-u", "-c", SERIAL, port, String(baud)], {
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    })
    let kept = ""
    const listeners: Parameters<Holder["onSaid"]>[0][] = []
    child.stdout.setEncoding("utf8")
    child.stdout.on("data", (chunk: string) => {
      const parts = (kept + chunk).split("\n")
      kept = parts.pop() ?? ""
      for (const part of parts) {
        let said: Record<string, unknown>
        try {
          said = JSON.parse(part) as Record<string, unknown>
        } catch {
          continue
        }
        const one = {
          ...(said.open === true ? { open: true as const } : {}),
          ...(typeof said.line === "string" ? { line: said.line } : {}),
          ...(typeof said.lost === "string" ? { lost: said.lost } : {}),
        }
        for (const listener of listeners) listener(one)
      }
    })
    child.stdin.on("error", () => {})
    return {
      send: (line) => {
        if (child.stdin.writable)
          child.stdin.write(`${JSON.stringify({ send: line })}\n`)
      },
      onSaid: (listener) => listeners.push(listener),
      onEnd: (listener) => {
        child.once("error", listener)
        child.once("exit", listener)
      },
      stop: () => {
        child.stdin.end()
        // (given a moment to let the port go as it should, then made to)
        setTimeout(() => child.kill(), 1500).unref()
      },
    }
  } catch {
    return null
  }
}

/** What a run begun is: going, or why not. */
export type { BenchStarted }

type Running = {
  key: string
  /** this run, of those of the card: what it says is told by it */
  id: string
  port: string
  test: BenchTest
  holder: Holder | null
  script: ChildProcess | null
  timer: NodeJS.Timeout | null
  /** lines not told yet: they go together, a few times a second */
  waiting: BenchLine[]
  over: boolean
}

type Given = {
  /** whether a run may go now: not while an agent is at work */
  may: () => boolean
  /** whether the boards watched are asking a port what it runs, just now */
  asking: (port: string) => boolean
  tell: (key: string, run: string, lines: BenchLine[]) => void
  ended: (key: string, run: string, end: BenchEnd) => void
  /** where the scripts let run are kept */
  trustFile: string
  /** (for a test: what holds a port, what runs a script, and the time) */
  hold?: (port: string) => Holder | null
  spawn?: (
    command: string,
    args: string[],
    folder: string,
    port: string
  ) => ChildProcess | null
  now?: () => number
}

/** How often lines are told, and whether an agent has begun, is looked at, ms. */
const EVERY_MS = 150
/**
 * How long a board being asked what it runs, or what chip it is, is waited for before
 * the port is taken: as long as reading its chip can take (twice 15 s, devices.ts).
 */
const ASKING_MS = 32_000
/** What a board is read at, where its firmware's platformio.ini does not say. */
const BAUD = 115200

/** The speed a firmware's board is read at: its `monitor_speed`, as `monitor` has it. */
export function baudOf(firmwareDir: string): number {
  try {
    const ini = fs.readFileSync(
      path.join(firmwareDir, "platformio.ini"),
      "utf8"
    )
    const said = /^\s*monitor_speed\s*=\s*(\d+)/m.exec(ini)?.[1]
    const baud = Number(said)
    return Number.isInteger(baud) && baud > 0 ? baud : BAUD
  } catch {
    return BAUD
  }
}

/** Words as the app says them in a run: in quotation marks. */
const quoted = (words: string) => `“${words}”`

export class Bench {
  private readonly runs = new Map<string, Running>()
  private timer: NodeJS.Timeout | null = null
  private readonly given: Given

  constructor(given: Given) {
    this.given = given
  }

  private now() {
    return this.given.now?.() ?? Date.now()
  }

  /** Whether a run holds a port. */
  holds(port: string): boolean {
    return [...this.runs.values()].some((run) => run.port === port && !run.over)
  }

  private trusted(): Record<string, true> {
    try {
      const read = JSON.parse(
        fs.readFileSync(this.given.trustFile, "utf8")
      ) as unknown
      return read && typeof read === "object"
        ? (read as Record<string, true>)
        : {}
    } catch {
      return {}
    }
  }

  private trust(hash: string) {
    const kept = { ...this.trusted(), [hash]: true as const }
    try {
      fs.mkdirSync(path.dirname(this.given.trustFile), { recursive: true })
      fs.writeFileSync(this.given.trustFile, JSON.stringify(kept))
    } catch {
      // (asked again next time: nothing worse)
    }
  }

  /**
   * Begin a run of one of a firmware's tests (or Watch) on the board on a port. A script
   * not let run yet is not begun: what it runs is given back, to be asked of the user,
   * and begun with `let` once they have.
   */
  async start(given: {
    key: string
    /** what the window knows the run by */
    run: string
    firmwareDir: string
    port: string
    test: string
    /** the user let the script run, as it was when they were asked (its hash) */
    allow?: string
  }): Promise<BenchStarted> {
    if (!this.given.may())
      return {
        ok: false,
        said: "Your agent is at work, and may write to the board: run it once it is done.",
      }
    const test =
      given.test === WATCH
        ? WATCHING
        : benchIn(given.firmwareDir).find((one) => one.id === given.test)
    if (!test) return { ok: false, said: "That test is not there any more." }
    if (test.trouble) return { ok: false, said: test.trouble }
    if (test.kind === "script") {
      const hash = scriptHash(given.firmwareDir)
      if (hash === null)
        return {
          ok: false,
          said: "Its bench/ folder is too big to be checked: ask your agent to keep only the tests' files in it.",
        }
      if (!this.trusted()[hash]) {
        // (let run as it was when asked: changed since, it is asked of again)
        if (given.allow !== hash)
          return {
            ok: false,
            ask: {
              command: (test.run ?? []).join(" "),
              words: test.run ?? [],
              folder: path.join(given.firmwareDir, BENCH_FOLDER),
              hash,
            },
          }
        this.trust(hash)
      }
    }
    // one run to a board, and to a test card
    for (const run of [...this.runs.values()])
      if (run.key === given.key || run.port === given.port)
        this.end(run, { how: "stopped", said: "Stopped, for another to run" })
    const run: Running = {
      key: given.key,
      id: given.run,
      port: given.port,
      test,
      holder: null,
      script: null,
      timer: null,
      waiting: [],
      over: false,
    }
    this.runs.set(given.key, run)
    this.ticking()
    this.say(
      run,
      "app",
      test.kind === "watch"
        ? `Watching the board on ${given.port.replace(/^\/dev\//, "")}`
        : `Running ${quoted(test.name)}`
    )
    // (what it does, and what the user is to do for it: the card lists its name alone)
    if (test.kind !== "watch" && test.about) this.say(run, "app", test.about)
    // (the boards watched may be asking this one what it runs, or what chip it is: it is
    // let finish, for the board not to be restarted under the test)
    const waitedFrom = this.now()
    if (this.given.asking(given.port))
      this.say(run, "app", "Waiting for the board to be read")
    while (this.given.asking(given.port) && this.now() - waitedFrom < ASKING_MS)
      await new Promise((done) => setTimeout(done, 200))
    if (run.over) return { ok: true }
    if (test.watch) this.watch(run, baudOf(given.firmwareDir))
    if (test.kind === "script") this.script(run, given.firmwareDir)
    if (test.seconds !== null) {
      const seconds = test.seconds
      run.timer = setTimeout(() => {
        this.end(
          run,
          test.kind === "script"
            ? { how: "timeout", said: `Stopped after ${seconds} s` }
            : test.until
              ? {
                  how: "timeout",
                  said: `The board did not say ${quoted(test.until)} in ${seconds} s`,
                }
              : { how: "done", said: `Done, after ${seconds} s` }
        )
      }, seconds * 1000)
    }
    return { ok: true }
  }

  /** Stop a run, where one is going. */
  stop(key: string) {
    const run = this.runs.get(key)
    if (run) this.end(run, { how: "stopped", said: "Stopped" })
  }

  /** Stop every run: the app is quitting. */
  rest() {
    for (const run of [...this.runs.values()])
      this.end(run, { how: "stopped", said: "Stopped" })
  }

  /** What the board says, read, and the test's lines sent to it once its port is open. */
  private watch(run: Running, baud: number) {
    const python = findPython()
    const holder = python
      ? (this.given.hold ?? ((port) => hold(python, port, baud)))(run.port)
      : (this.given.hold?.(run.port) ?? null)
    if (!holder) {
      this.end(run, {
        how: "failed",
        said: "The board cannot be read yet: it is read with what the first build of a firmware puts on this computer",
      })
      return
    }
    run.holder = holder
    let opened = false
    let away = false
    holder.onSaid((said) => {
      if (run.over) return
      if (said.open) {
        if (away) this.say(run, "app", "The board is back")
        away = false
        if (opened) return
        opened = true
        for (const line of run.test.send) {
          holder.send(line)
          this.say(run, "app", `Sent ${quoted(line)}`)
        }
      } else if (said.line !== undefined) {
        this.say(run, "board", said.line)
        if (
          run.test.until &&
          run.test.kind === "board" &&
          said.line.includes(run.test.until)
        )
          this.end(run, {
            how: "done",
            said: `Done: the board said ${quoted(run.test.until)}`,
          })
      } else if (said.lost !== undefined && denied(said.lost)) {
        this.end(run, { how: "failed", said: DENIED })
      } else if (said.lost !== undefined && !away) {
        away = true
        this.say(
          run,
          "app",
          opened
            ? "The board went away (restarting, or unplugged): waiting for it"
            : "Waiting for the board's port"
        )
      }
    })
    holder.onEnd(() => {
      if (!run.over && run.holder === holder)
        this.end(run, { how: "failed", said: "The board could not be read" })
    })
  }

  /** The test's own script, run, its lines read. */
  private script(run: Running, firmwareDir: string) {
    const folder = path.join(firmwareDir, BENCH_FOLDER)
    const python = findPython()
    const words = (run.test.run ?? []).map((word) =>
      word
        .replaceAll("{port}", run.port)
        .replaceAll("{python}", python ?? "python3")
    )
    const [given, ...args] = words
    if (!given) return
    // (a path is of bench/, as the kit runs it: not of wherever the app was started)
    const command =
      given.includes("/") && !path.isAbsolute(given)
        ? path.join(folder, given)
        : given
    void (async () => {
      const child = this.given.spawn
        ? this.given.spawn(command, args, folder, run.port)
        : await (async () => {
            const file = await locate(command)
            if (!file) return null
            try {
              return spawn(file, args, {
                cwd: folder,
                env: {
                  ...cleanEnv(),
                  ENCLOSE_PORT: run.port,
                  PYTHONUNBUFFERED: "1",
                },
                stdio: ["ignore", "pipe", "pipe"],
                // (its own group, for all it starts to be stopped with it)
                detached: process.platform !== "win32",
                windowsHide: true,
              })
            } catch {
              return null
            }
          })()
      if (run.over) {
        if (child) stopScript(child)
        return
      }
      if (!child) {
        this.end(run, {
          how: "failed",
          said: `${quoted(command)} is not on this computer`,
        })
        return
      }
      run.script = child
      for (const stream of [child.stdout, child.stderr]) {
        let kept = ""
        stream?.setEncoding("utf8")
        stream?.on("data", (chunk: string) => {
          const parts = (kept + chunk).split(/\r?\n/)
          kept = parts.pop() ?? ""
          for (const part of parts) this.say(run, "test", part)
        })
        stream?.on("end", () => {
          if (kept) this.say(run, "test", kept)
          kept = ""
        })
      }
      child.once("error", (error) => {
        if (!run.over)
          this.end(run, {
            how: "failed",
            said: `It did not start: ${error.message}`,
          })
      })
      // (once its lines are all in: "exit" can come before the last of them)
      child.once("close", (code, signal) => {
        if (run.over) return
        run.script = null
        this.end(
          run,
          code === 0
            ? { how: "done", said: "Done" }
            : {
                how: "failed",
                said: signal ? `Ended by ${signal}` : `Ended with code ${code}`,
              }
        )
      })
    })()
  }

  private say(run: Running, from: BenchLine["from"], text: string) {
    // (a line is one line: what would break it elsewhere, in the agent's prompt, is a
    // space)
    run.waiting.push({
      at: this.now(),
      from,
      text: text.replace(/[\r\u2028\u2029]/g, " "),
    })
  }

  private end(run: Running, end: BenchEnd) {
    if (run.over) return
    run.over = true
    if (run.timer) clearTimeout(run.timer)
    run.holder?.stop()
    run.holder = null
    if (run.script) stopScript(run.script)
    run.script = null
    this.say(run, "app", end.said)
    this.flush(run)
    if (this.runs.get(run.key) === run) this.runs.delete(run.key)
    this.given.ended(run.key, run.id, end)
  }

  private flush(run: Running) {
    if (run.waiting.length === 0) return
    const lines = run.waiting
    run.waiting = []
    this.given.tell(run.key, run.id, lines)
  }

  /** Lines told, and runs stopped as an agent begins, for as long as one is going. */
  private ticking() {
    if (this.timer) return
    this.timer = setInterval(() => {
      if (!this.given.may())
        for (const run of [...this.runs.values()])
          this.end(run, {
            how: "stopped",
            said: "Stopped: your agent is at work, and may write to the board",
          })
      for (const run of this.runs.values()) this.flush(run)
      if (this.runs.size === 0 && this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
    }, EVERY_MS)
  }
}

/** How long a script is given to stop when asked, before it is made to, ms. */
const STOPPING_MS = 2000

/** A script stopped, and all it started: asked to, and made to where it has not. */
function stopScript(child: ChildProcess) {
  const send = (signal: NodeJS.Signals) => {
    try {
      if (process.platform !== "win32" && child.pid)
        process.kill(-child.pid, signal)
      else child.kill(signal)
    } catch {
      // (gone already)
    }
  }
  send("SIGTERM")
  setTimeout(() => send("SIGKILL"), STOPPING_MS).unref()
}

/** Whether the port could not be opened for want of permission: Linux, mostly. */
const denied = (said: string) => /permission denied|errno 13|EACCES/i.test(said)

/** What a run says where that is so. */
export const DENIED =
  "This computer does not let Enclose open the board's port. On Linux, add yourself to the dialout group (sudo usermod -aG dialout $USER), then log out and back in."
