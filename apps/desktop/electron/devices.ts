// The boards plugged into this computer, watched for as long as the project map shows
// them (see shared/devices-format.ts). The USB serial ports are listed, and a board
// asked what it runs, by a small Python script run with PlatformIO's own Python (pyserial
// comes with it, and lists ports the same on every system): the one an agent's first
// build of a firmware put on the computer (kit/firmware.mjs). Until then nothing is
// watched.
//
// Asking a board opens its port, which restarts some boards and would get in the way of
// an agent writing to one. So a board is asked only while no agent is at work, and only
// one the user has just plugged in, one the app has written to the like of before, or a
// chip maker's own USB (an ESP32's, which is never anything but a board to be written
// to): never a thing that was there all along and is none of the app's (a printer at
// work, say).
//
// One that does not say what it runs is asked what chip it is, with Espressif's own tool
// (esptool, which PlatformIO fetches with the first build for one of their chips): by
// its chip a board is told from another, and shown beside the firmware of the board
// that is designed with it. That restarts it, twice: into its bootloader, and out.
import { execFile, spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import {
  ASKS,
  chipOfProbe,
  readSaid,
  saidBlank,
  usbKey,
  usbKind,
  type Asked,
  type Chip,
  type PluggedBoard,
  type UsbPort,
} from "../shared/devices-format"

/**
 * What lists the ports and asks a board, a line of JSON at a time. It says
 * {"ports": [...]} whenever they change, and to {"ask": port, "baud": n} what was heard
 * of the board: {"asked": port, "said": text}. It ends when it is told nothing more.
 */
const WATCH = `
import json, queue, re, sys, threading, time
import serial
from serial.tools import list_ports

asks = queue.Queue()
over = threading.Event()
# (what a board says it runs; or that it is a chip with nothing on it, which is all
# there is to hear of one)
SAID = re.compile(rb"(enclose! \\S+ \\S+ \\S+ \\S+|\\] enclose: \\S+ \\S+, board revision \\S+, source \\S+|invalid header: 0xffffffff)\\r?\\n")

def hear():
    for line in sys.stdin:
        try:
            asks.put(json.loads(line))
        except ValueError:
            pass
    over.set()
    asks.put(None)

def say(what):
    sys.stdout.write(json.dumps(what) + "\\n")
    sys.stdout.flush()

def listed():
    found = []
    for one in list_ports.comports():
        if one.vid is None or one.pid is None:
            continue
        found.append({
            "port": one.device,
            "vid": one.vid,
            "pid": one.pid,
            "serial": one.serial_number,
            "product": one.product or one.description or None,
        })
    return sorted(found, key=lambda one: one["port"])

def ask(port, baud, seconds):
    heard = b""
    error = None
    end = time.time() + seconds
    # (kept at while there is time: a board that is restarting is off USB for a moment,
    # and its port cannot be opened, or goes as it is read)
    while time.time() < end and not over.is_set() and not SAID.search(heard):
        s = serial.Serial()
        s.port = port
        s.baudrate = baud
        s.timeout = 0.1
        s.write_timeout = 0.5
        # (its lines as Espressif's own monitor has them, which restarts none of their
        # chips: DTR on and RTS off while it is open, and both off before it is closed,
        # so that closing it changes nothing. RTS on without DTR is what restarts one.)
        s.dtr = True
        s.rts = False
        try:
            s.open()
            try:
                asked = 0.0
                while time.time() < end and not over.is_set():
                    # asked again every so often: one that has just started is not
                    # listening yet
                    if time.time() - asked > 0.6:
                        try:
                            s.write(b"\\n${ASKS}\\n")
                        except serial.SerialTimeoutException:
                            pass
                        asked = time.time()
                    heard = (heard + s.read(4096))[-16384:]
                    if SAID.search(heard):
                        break
                error = None
            finally:
                try:
                    s.dtr = False
                except Exception:
                    pass
                s.close()
        except Exception as failed:
            error = str(failed)
            time.sleep(0.2)
    return {"said": heard.decode("utf-8", "replace"), "error": error}

threading.Thread(target=hear, daemon=True).start()
last = None
while not over.is_set():
    try:
        now = listed()
    except Exception:
        now = last or []
    if now != last:
        last = now
        say({"ports": now})
    try:
        one = asks.get(timeout=1.0)
    except queue.Empty:
        continue
    if not one or "ask" not in one:
        continue
    answer = ask(one["ask"], int(one.get("baud") or 115200), float(one.get("seconds") or 4))
    say({"asked": one["ask"], **answer})
`

/** PlatformIO's own Python, as kit/firmware.mjs set it up: null until it has. */
export function findPython(home = os.homedir()): string | null {
  const base = path.join(home, ".platformio", "enclose")
  let names: string[]
  try {
    names = fs.readdirSync(base)
  } catch {
    return null
  }
  for (const name of names
    .filter((one) => one.startsWith("platformio-"))
    .sort()
    .reverse()) {
    const python =
      process.platform === "win32"
        ? path.join(base, name, "Scripts", "python.exe")
        : path.join(base, name, "bin", "python")
    // (one whose setting up was done: kit/firmware.mjs writes enclose.json last)
    if (
      fs.existsSync(python) &&
      fs.existsSync(path.join(base, name, "enclose.json"))
    )
      return python
  }
  return null
}

/** What runs the script, as the watcher needs it: its lines in, its lines out, its end. */
export type Watcher = {
  write(line: string): void
  onLine(listener: (line: string) => void): void
  onEnd(listener: () => void): void
  stop(): void
}

/** The script, run with a Python: null where it could not be started. */
function run(python: string): Watcher | null {
  try {
    const child = spawn(python, ["-u", "-c", WATCH], {
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    })
    let kept = ""
    const lines: ((line: string) => void)[] = []
    child.stdout.setEncoding("utf8")
    child.stdout.on("data", (chunk: string) => {
      const parts = (kept + chunk).split("\n")
      kept = parts.pop() ?? ""
      for (const line of parts) for (const listener of lines) listener(line)
    })
    // (written to after it has gone: nothing to be done about it)
    child.stdin.on("error", () => {})
    return {
      write: (line) => {
        if (child.stdin.writable) child.stdin.write(`${line}\n`)
      },
      onLine: (listener) => lines.push(listener),
      onEnd: (listener) => {
        child.once("error", listener)
        child.once("exit", listener)
      },
      stop: () => {
        child.stdin.end()
        child.kill()
      },
    }
  } catch {
    return null
  }
}

/**
 * Espressif's tool, as PlatformIO has it among its packages: how it is run, and whether
 * it is one from before its commands were renamed. Null until a build has fetched it.
 */
export function findEsptool(
  home = os.homedir()
): { command: string; before: string[]; old: boolean } | null {
  const packages = path.join(home, ".platformio", "packages")
  const now = path.join(
    packages,
    "tool-esptool",
    process.platform === "win32" ? "esptool.exe" : "esptool"
  )
  if (fs.existsSync(now)) return { command: now, before: [], old: false }
  const script = path.join(packages, "tool-esptoolpy", "esptool.py")
  const python = findPython(home)
  if (python && fs.existsSync(script))
    return { command: python, before: [script], old: true }
  return null
}

/** How long the tool is given to say what a chip is, ms. */
const PROBE_MS = 15_000

/**
 * What Espressif's tool says of the chip on a port, asked for its flash: null where
 * the tool is not there, or said nothing. The board is restarted when it has answered,
 * to run what it ran.
 */
function probe(port: string, signal: AbortSignal): Promise<string | null> {
  const tool = findEsptool()
  if (!tool) return Promise.resolve(null)
  const once = () =>
    new Promise<string | null>((resolve) => {
      execFile(
        tool.command,
        [
          ...tool.before,
          "--port",
          port,
          "--connect-attempts",
          "2",
          "--after",
          tool.old ? "hard_reset" : "hard-reset",
          tool.old ? "flash_id" : "flash-id",
        ],
        { timeout: PROBE_MS, signal, windowsHide: true, maxBuffer: 1 << 20 },
        // (what it got to say is kept where it failed part of the way)
        (_error, said) => resolve(said || null)
      )
    })
  // (again, once, where nothing came of it: a board that is restarting is off USB for
  // a moment)
  return once().then((said) =>
    chipOfProbe(said) || signal.aborted ? said : once()
  )
}

/** How often what is to be done next is looked at, ms. */
const EVERY_MS = 500
/** How long a board that has just been plugged in is left to start before it is asked. */
const SETTLE_MS = 1500
/**
 * How long a board that has gone is still taken to be the same one where it comes back:
 * one that restarts (as being asked can make it) is off USB for a moment, and is not to
 * be asked again for that, over and over.
 */
const BACK_MS = 3000
/**
 * And how long it is still said to be there: a new board with nothing on it restarts
 * every couple of seconds, and is not to come and go on the map as it does.
 */
const HOLD_MS = 1500
/**
 * Whose USB is always a board to be written to, by who made it: Espressif's, on their
 * chips themselves. (Not the chips that give any board a port, a printer's too.)
 */
const BOARDS = new Set(["303a"])
/** How long a Python that was not there is left before it is looked for again. */
const LOOK_AGAIN_MS = 10_000

type Kept = PluggedBoard & {
  /** when it may next be asked (ms): a while after it was plugged in */
  due: number
  /** plugged in while the app was watching: the user's doing, just now */
  fresh: boolean
  /** it was asked, since it was plugged in or an agent was last at work */
  tried: boolean
  /** it was asked what chip it is, since it was plugged in: once is enough */
  probed: boolean
  /** when it went (ms), where it is not there just now: kept a while, in case it is back */
  gone: number | null
}

type Given = {
  /** whether a board may be asked now: not while an agent is at work */
  may: () => boolean
  /** the kinds of board the app has written to before ("303a:1001") */
  known: () => Set<string>
  /** whether a port is held by a run of a test (electron/bench.ts): it is not asked */
  busy?: (port: string) => boolean
  tell: (boards: PluggedBoard[]) => void
  /** (for a test: what runs the script, what asks a board for its chip, and the time) */
  run?: () => Watcher | null
  probe?: (port: string, signal: AbortSignal) => Promise<string | null>
  now?: () => number
}

export class Devices {
  private watcher: Watcher | null = null
  private timer: NodeJS.Timeout | null = null
  private readonly boards = new Map<string, Kept>()
  /** the port being asked, while one is */
  private asking: string | null = null
  /** what stops the asking of a board for its chip, while one is asked */
  private probing: AbortController | null = null
  /**
   * The port a board's chip is being read on, until the tool is done with it: even
   * where what it says is no longer waited for. Stopped partway, the tool would leave
   * the board in its bootloader, so it is let finish.
   */
  private reading: string | null = null
  /**
   * The chips read, by the board each was read off (its own name on USB): a board's
   * chip is the same the next time it is plugged in, and it is not restarted to be
   * asked again.
   */
  private readonly chips = new Map<string, Chip>()
  /** nothing has been listed yet since watching began: what is there was there before */
  private first = true
  /** an agent was at work when last looked: boards are asked again once it is not */
  private held = false
  private looked = -Infinity

  private readonly given: Given

  constructor(given: Given) {
    this.given = given
  }

  private now() {
    return this.given.now?.() ?? Date.now()
  }

  /** Whether a port is being asked what it runs, or what chip it is, just now. */
  isAsking(port: string): boolean {
    return this.asking === port || this.reading === port
  }

  /** The boards plugged in, as they are known now. */
  list(): PluggedBoard[] {
    const now = this.now()
    return [...this.boards.values()]
      .filter((one) => one.gone === null || now - one.gone <= HOLD_MS)
      .map((one) => ({
        port: one.port,
        vid: one.vid,
        pid: one.pid,
        serial: one.serial,
        product: one.product,
        running: one.running,
        asked: one.asked,
        since: one.since,
        blank: one.blank,
        chip: one.chip,
        denied: one.denied,
      }))
  }

  /** Begin watching, where it is not already: the boards as they are known now. */
  watch(): PluggedBoard[] {
    if (!this.timer) {
      this.timer = setInterval(() => this.step(), EVERY_MS)
      this.step()
    }
    return this.list()
  }

  /** Stop watching, and forget what was there. */
  rest() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.watcher?.stop()
    this.watcher = null
    this.asking = null
    // (what the chip is read with is let finish: what it says is not waited for)
    this.probing = null
    this.looked = -Infinity
    this.told = "[]"
    this.boards.clear()
  }

  private begin() {
    const now = this.now()
    if (now - this.looked < LOOK_AGAIN_MS) return
    this.looked = now
    const watcher = this.given.run
      ? this.given.run()
      : (() => {
          const python = findPython()
          return python ? run(python) : null
        })()
    if (!watcher) return
    this.watcher = watcher
    this.first = true
    watcher.onLine((line) => {
      if (this.watcher === watcher) this.heard(line)
    })
    watcher.onEnd(() => {
      if (this.watcher !== watcher) return
      this.watcher = null
      this.asking = null
      this.probing = null
      this.boards.clear()
      this.report()
    })
  }

  /** what the window was last told, as it was told it */
  private told = "[]"

  /** Tell of the boards, where they are not as they were last told. */
  private report() {
    const boards = this.list()
    const now = JSON.stringify(boards)
    if (now === this.told) return
    this.told = now
    this.given.tell(boards)
  }

  /** A line of what the script says. */
  private heard(line: string) {
    let said: {
      ports?: unknown
      asked?: unknown
      said?: unknown
      error?: unknown
    }
    try {
      said = JSON.parse(line) as typeof said
    } catch {
      return
    }
    if (Array.isArray(said.ports)) this.listed(said.ports as UsbPort[])
    else if (typeof said.asked === "string") {
      if (this.asking === said.asked) this.asking = null
      const board = this.boards.get(said.asked)
      if (!board) return
      board.running = readSaid(said.said)
      board.blank = saidBlank(said.said)
      board.denied =
        typeof said.error === "string" &&
        /permission denied|errno 13|EACCES/i.test(said.error)
      // one that does not say what it runs: which chip it is tells whose board it is
      if (
        !board.running &&
        !board.chip &&
        !board.probed &&
        this.asking === null &&
        this.given.may() &&
        !this.given.busy?.(board.port) &&
        this.asks(board, this.given.known())
      )
        this.read(board)
      else board.asked = "done"
      this.report()
    }
  }

  /**
   * Ask a board what chip it is: it is still being asked until that is known, and no
   * other is asked meanwhile.
   */
  private read(board: Kept) {
    const stop = new AbortController()
    board.probed = true
    this.asking = board.port
    this.reading = board.port
    this.probing = stop
    void (this.given.probe ?? probe)(board.port, stop.signal)
      .catch(() => null)
      .then((said) => {
        if (this.reading === board.port) this.reading = null
        // (watching has stopped since, or begun again: nothing is waiting for it)
        if (this.probing !== stop) return
        this.probing = null
        this.asking = null
        if (this.boards.get(board.port) !== board) return
        board.chip = chipOfProbe(said)
        const key = usbKey(board)
        if (key && board.chip) this.chips.set(key, board.chip)
        board.asked = "done"
        this.report()
      })
  }

  /** The ports as they are now: what has gone is forgotten, what is new is to be asked. */
  private listed(ports: UsbPort[]) {
    const now = this.now()
    const there = new Set(ports.map((one) => one.port))
    for (const board of this.boards.values())
      if (!there.has(board.port)) board.gone ??= now
    const known = this.given.known()
    for (const one of ports) {
      const had = this.boards.get(one.port)
      if (had && had.gone === null) continue
      if (
        had &&
        now - (had.gone ?? now) <= BACK_MS &&
        usbKind(had) === usbKind(one) &&
        had.serial === (typeof one.serial === "string" ? one.serial : null)
      ) {
        // back at once: the same board, having restarted. What was asked of it stands.
        had.gone = null
        if (had.tried && this.asking !== had.port) had.asked = "done"
        continue
      }
      const fresh = !this.first
      this.boards.set(one.port, {
        port: String(one.port),
        vid: Number(one.vid),
        pid: Number(one.pid),
        serial: typeof one.serial === "string" ? one.serial : null,
        product: typeof one.product === "string" ? one.product : null,
        running: null,
        asked: !(fresh || this.asks(one, known))
          ? "no"
          : this.given.may()
            ? "asking"
            : "waiting",
        since: now,
        due: now + SETTLE_MS,
        fresh,
        tried: false,
        probed: false,
        gone: null,
        blank: false,
        denied: false,
        chip:
          this.chips.get(
            usbKey({
              vid: Number(one.vid),
              pid: Number(one.pid),
              serial: typeof one.serial === "string" ? one.serial : null,
            }) ?? ""
          ) ?? null,
      })
    }
    this.first = false
    this.report()
  }

  /** Whether a board that was there all along is one to ask: one of a kind that is safe to. */
  private asks(port: { vid: number; pid: number }, known: Set<string>) {
    const kind = usbKind(port)
    return known.has(kind) || BOARDS.has(kind.slice(0, 4))
  }

  /** What is to be done next: the script started, a board asked. */
  private step() {
    if (!this.watcher) this.begin()
    if (!this.watcher) return
    const now = this.now()
    const may = this.given.may()
    for (const board of [...this.boards.values()])
      if (board.gone !== null && now - board.gone > BACK_MS)
        this.boards.delete(board.port)
    // an agent was at work and is not any more: what it wrote to runs something else now
    if (may && this.held) {
      const known = this.given.known()
      for (const board of this.boards.values())
        if (board.fresh || this.asks(board, known)) {
          board.asked = "waiting"
          board.due = now + SETTLE_MS
          board.tried = false
        }
    }
    this.held = !may
    for (const board of this.boards.values()) {
      if (board.asked !== "waiting" && board.asked !== "asking") continue
      if (board.port === this.asking || board.gone !== null) continue
      // (a port a test is running on is the test's: it is asked once that is done)
      const free = may && !this.given.busy?.(board.port)
      const next: Asked = free ? "asking" : "waiting"
      board.asked = next
      if (!free || this.asking || now < board.due) continue
      this.asking = board.port
      board.tried = true
      this.watcher.write(JSON.stringify({ ask: board.port }))
    }
    this.report()
  }
}
