import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { BenchEnd, BenchLine } from "../shared/bench-format"
import { baudOf, Bench, benchIn, scriptHash, type Holder } from "./bench"

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bench-"))
  fs.mkdirSync(path.join(dir, "bench"))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const write = (name: string, what: unknown) => {
  const file = path.join(dir, "bench", name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof what === "string" ? what : JSON.stringify(what))
}

const LED = {
  name: "Cycle the LED",
  about: "Red, green, then blue",
  send: ["led cycle"],
  until: "led: done",
  seconds: 5,
}

describe("a firmware's tests", () => {
  it("are read from its bench/, in the order of their names, broken ones too", () => {
    write("led.json", LED)
    write("a-tone.json", {
      name: "Tone",
      about: "A tone",
      run: ["{python}", "tone.py"],
    })
    write("broken.json", "{ not json")
    write("watch.json", LED)
    write("Not A Test.json", LED)
    write("notes.txt", "hello")
    const tests = benchIn(dir)
    expect(tests.map((one) => one.id)).toEqual(["a-tone", "broken", "led"])
    expect(tests[0]).toMatchObject({ kind: "script", trouble: null })
    expect(tests[1].trouble).toBe("Its file is not JSON that reads.")
    expect(tests[2]).toMatchObject({ kind: "board", until: "led: done" })
    expect(benchIn(path.join(dir, "none"))).toEqual([])
  })

  it("are asked of again, to be run, once anything in bench/ has changed", () => {
    write("tone.json", {
      name: "Tone",
      about: "A tone",
      run: ["{python}", "tone.py", "-v"],
    })
    write("tone.py", "import helpers")
    write("lib/helpers.py", "print('a')")
    const first = scriptHash(dir)
    expect(first).not.toBeNull()
    expect(scriptHash(dir)).toBe(first)
    // (what the script imports, from a folder of bench/, unnamed in the test)
    write("lib/helpers.py", "print('b')")
    const second = scriptHash(dir)
    expect(second).not.toBe(first)
    write("other.json", { name: "Other", about: "x", send: ["o"] })
    expect(scriptHash(dir)).not.toBe(second)
  })
})

/** What stands in for the port's script: what it was sent, and a way to have it say something. */
function fakeHolder() {
  const sent: string[] = []
  let said: Parameters<Holder["onSaid"]>[0] = () => {}
  let stopped = false
  const holder: Holder = {
    send: (line) => sent.push(line),
    onSaid: (listener) => (said = listener),
    onEnd: () => {},
    stop: () => (stopped = true),
  }
  return {
    holder,
    sent,
    says: (
      what: Parameters<Holder["onSaid"]>[0] extends (x: infer T) => void
        ? T
        : never
    ) => said(what),
    stopped: () => stopped,
  }
}

describe("the speed a board is read at", () => {
  it("is its firmware's monitor_speed, or 115200", () => {
    expect(baudOf(dir)).toBe(115200)
    fs.writeFileSync(
      path.join(dir, "platformio.ini"),
      "[env:device]\nboard = esp32dev\nmonitor_speed = 921600\n"
    )
    expect(baudOf(dir)).toBe(921600)
  })
})

describe("Bench", () => {
  const benching = () => {
    const port = fakeHolder()
    const state = {
      may: true,
      asking: false,
      lines: [] as { key: string; run: string; lines: BenchLine[] }[],
      ends: [] as { key: string; run: string; end: BenchEnd }[],
    }
    const bench = new Bench({
      may: () => state.may,
      asking: () => state.asking,
      tell: (key, run, lines) => state.lines.push({ key, run, lines }),
      ended: (key, run, end) => state.ends.push({ key, run, end }),
      trustFile: path.join(dir, "allowed.json"),
      hold: () => port.holder,
    })
    const said = (run = "1") =>
      state.lines
        .filter((one) => one.run === run)
        .flatMap((one) => one.lines)
        .map((line) => `${line.from}: ${line.text}`)
    return { bench, port, state, said }
  }
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("sends a test's lines once the port is open, and is done when the board says so", async () => {
    write("led.json", LED)
    const { bench, port, state, said } = benching()
    const started = await bench.start({
      key: "p\nmain",
      run: "1",
      firmwareDir: dir,
      port: "/dev/b",
      test: "led",
    })
    expect(started).toEqual({ ok: true })
    expect(bench.holds("/dev/b")).toBe(true)
    expect(port.sent).toEqual([])
    port.says({ open: true })
    expect(port.sent).toEqual(["led cycle"])
    port.says({ line: "[I] led: red" })
    port.says({ line: "[I] led: done" })
    expect(state.ends).toEqual([
      {
        key: "p\nmain",
        run: "1",
        end: { how: "done", said: "Done: the board said “led: done”" },
      },
    ])
    expect(said()).toEqual([
      "app: Running “Cycle the LED”",
      "app: Red, green, then blue",
      "app: Sent “led cycle”",
      "board: [I] led: red",
      "board: [I] led: done",
      "app: Done: the board said “led: done”",
    ])
    expect(port.stopped()).toBe(true)
    expect(bench.holds("/dev/b")).toBe(false)
  })

  it("says so where the board does not answer in time", async () => {
    write("led.json", LED)
    const { bench, port, state } = benching()
    await bench.start({
      key: "k",
      run: "1",
      firmwareDir: dir,
      port: "/dev/b",
      test: "led",
    })
    port.says({ open: true })
    vi.advanceTimersByTime(5000)
    expect(state.ends[0].end).toEqual({
      how: "timeout",
      said: "The board did not say “led: done” in 5 s",
    })
  })

  it("watches until stopped, and says when the board goes away and is back", async () => {
    const { bench, port, state, said } = benching()
    await bench.start({
      key: "k",
      run: "1",
      firmwareDir: dir,
      port: "/dev/cu.b",
      test: "watch",
    })
    port.says({ open: true })
    port.says({ lost: "gone" })
    port.says({ open: true })
    vi.advanceTimersByTime(60_000)
    expect(state.ends).toEqual([])
    bench.stop("k")
    expect(said()).toEqual([
      "app: Watching the board on cu.b",
      "app: The board went away (restarting, or unplugged): waiting for it",
      "app: The board is back",
      "app: Stopped",
    ])
  })

  it("runs nothing while an agent is at work, and stops a run as one begins", async () => {
    const { bench, state } = benching()
    state.may = false
    expect(
      await bench.start({
        key: "k",
        run: "1",
        firmwareDir: dir,
        port: "/dev/b",
        test: "watch",
      })
    ).toMatchObject({ ok: false })
    state.may = true
    await bench.start({
      key: "k",
      run: "2",
      firmwareDir: dir,
      port: "/dev/b",
      test: "watch",
    })
    state.may = false
    vi.advanceTimersByTime(200)
    expect(state.ends.at(-1)).toMatchObject({
      run: "2",
      end: {
        how: "stopped",
        said: "Stopped: your agent is at work, and may write to the board",
      },
    })
    expect(bench.holds("/dev/b")).toBe(false)
  })

  it("stops the run going on a board when another begins, which is told by its own id", async () => {
    const { bench, state } = benching()
    await bench.start({
      key: "k",
      run: "1",
      firmwareDir: dir,
      port: "/dev/b",
      test: "watch",
    })
    await bench.start({
      key: "k",
      run: "2",
      firmwareDir: dir,
      port: "/dev/b",
      test: "watch",
    })
    expect(state.ends).toEqual([
      {
        key: "k",
        run: "1",
        end: { how: "stopped", said: "Stopped, for another to run" },
      },
    ])
    expect(bench.holds("/dev/b")).toBe(true)
  })

  it("asks before a script is first run, and runs it once let", async () => {
    vi.useRealTimers()
    write("hello.json", {
      name: "Hello",
      about: "Says hello",
      run: [
        process.execPath,
        "-e",
        "console.log('hello ' + process.env.ENCLOSE_PORT)",
      ],
      watch: false,
    })
    const ended = new Promise<BenchEnd>((resolve) => {
      const lines: BenchLine[] = []
      const bench = new Bench({
        may: () => true,
        asking: () => false,
        tell: (_key, _run, told) => lines.push(...told),
        ended: (_key, _run, end) => {
          expect(lines.map((line) => `${line.from}: ${line.text}`)).toEqual([
            "app: Running “Hello”",
            "app: Says hello",
            "test: hello /dev/b",
            "app: Done",
          ])
          resolve(end)
        },
        trustFile: path.join(dir, "allowed.json"),
        spawn: (command, args, folder, port) =>
          spawn(command, args, {
            cwd: folder,
            env: { ...process.env, ENCLOSE_PORT: port },
            stdio: ["ignore", "pipe", "pipe"],
          }),
      })
      const given = {
        key: "k",
        run: "1",
        firmwareDir: dir,
        port: "/dev/b",
        test: "hello",
      }
      void (async () => {
        const asked = await bench.start(given)
        expect(asked).toMatchObject({
          ok: false,
          ask: { folder: path.join(dir, "bench") },
        })
        const hash = "ask" in asked ? asked.ask.hash : ""
        // (let run as something else than what is there now: asked again)
        expect(
          await bench.start({ ...given, allow: "0".repeat(64) })
        ).toMatchObject({ ok: false, ask: { hash } })
        expect(await bench.start({ ...given, allow: hash })).toEqual({
          ok: true,
        })
        // (let once, it is not asked of again)
        expect(fs.existsSync(path.join(dir, "allowed.json"))).toBe(true)
      })()
    })
    expect(await ended).toEqual({ how: "done", said: "Done" })
  })
})
