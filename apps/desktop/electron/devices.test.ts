import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { PluggedBoard } from "../shared/devices-format"
import { Devices, type Watcher } from "./devices"

/** What stands in for the script: what it was told, and a way to have it say something. */
function fake() {
  const told: string[] = []
  let line: (line: string) => void = () => {}
  let end: () => void = () => {}
  const watcher: Watcher = {
    write: (one) => told.push(one),
    onLine: (listener) => (line = listener),
    onEnd: (listener) => (end = listener),
    stop: () => {},
  }
  return {
    watcher,
    told,
    says: (what: unknown) => line(JSON.stringify(what)),
    ends: () => end(),
  }
}
const port = (name: string, vid = 0x1a86) => ({
  port: name,
  vid,
  pid: 0x1001,
  serial: null,
  product: null,
})

describe("Devices", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const watching = (given: { known?: string[] } = {}) => {
    const script = fake()
    const state = {
      may: true,
      /** the ports a test is running on */
      busy: new Set<string>(),
      tolds: [] as PluggedBoard[][],
      /** the ports asked for their chip, and what each is yet to be answered with */
      probed: [] as string[],
      answer: [] as ((said: string | null) => void)[],
    }
    const devices = new Devices({
      may: () => state.may,
      busy: (port) => state.busy.has(port),
      known: () => new Set(given.known ?? []),
      tell: (boards) => state.tolds.push(boards),
      run: () => script.watcher,
      probe: (port) => {
        state.probed.push(port)
        return new Promise((resolve) => state.answer.push(resolve))
      },
    })
    devices.watch()
    return { script, state, devices }
  }
  const asked = (devices: Devices) =>
    Object.fromEntries(devices.list().map((one) => [one.port, one.asked]))

  it("asks a board that is plugged in while it watches, once it has had time to start", () => {
    const { script, devices, state } = watching()
    script.says({ ports: [port("/dev/old")] })
    // what was there before is not the app's to open: it could be anything
    expect(asked(devices)).toEqual({ "/dev/old": "no" })
    script.says({ ports: [port("/dev/old"), port("/dev/new")] })
    vi.advanceTimersByTime(1000)
    expect(asked(devices)).toEqual({ "/dev/old": "no", "/dev/new": "asking" })
    expect(script.told).toEqual([])
    vi.advanceTimersByTime(1000)
    expect(script.told).toEqual([JSON.stringify({ ask: "/dev/new" })])
    script.says({
      asked: "/dev/new",
      said: "enclose! talk-mic 0.0.1 A 3f2a9c1b6d0e4a7f\r\n",
    })
    expect(devices.list()[1]).toMatchObject({
      port: "/dev/new",
      asked: "done",
      running: { name: "talk-mic", version: "0.0.1" },
    })
    expect(state.tolds.at(-1)).toEqual(devices.list())
    // and not again
    vi.advanceTimersByTime(5000)
    expect(script.told).toHaveLength(1)
    // pulled out, it is gone a moment later
    script.says({ ports: [port("/dev/old")] })
    vi.advanceTimersByTime(2000)
    expect(Object.keys(asked(devices))).toEqual(["/dev/old"])
    devices.rest()
  })

  it("asks one that was there before only where the app wrote to its like, or it is a chip's own USB", () => {
    const { script, devices } = watching({ known: ["10c4:1001"] })
    script.says({
      ports: [
        port("/dev/mine", 0x10c4),
        port("/dev/other"),
        port("/dev/esp", 0x303a),
      ],
    })
    vi.advanceTimersByTime(2500)
    expect(script.told).toEqual([JSON.stringify({ ask: "/dev/mine" })])
    expect(asked(devices)).toEqual({
      "/dev/mine": "asking",
      "/dev/other": "no",
      "/dev/esp": "asking",
    })
    devices.rest()
  })

  it("leaves the port a test is running on alone, and asks it once the test is done", () => {
    const { script, devices, state } = watching()
    script.says({ ports: [] })
    state.busy.add("/dev/new")
    script.says({ ports: [port("/dev/new")] })
    vi.advanceTimersByTime(5000)
    expect(script.told).toEqual([])
    expect(devices.isAsking("/dev/new")).toBe(false)
    state.busy.clear()
    vi.advanceTimersByTime(1000)
    expect(script.told).toEqual([JSON.stringify({ ask: "/dev/new" })])
    expect(devices.isAsking("/dev/new")).toBe(true)
    devices.rest()
  })

  it("leaves a board alone while an agent is at work, and asks again once it is not", () => {
    const { script, devices, state } = watching()
    script.says({ ports: [] })
    state.may = false
    script.says({ ports: [port("/dev/new")] })
    vi.advanceTimersByTime(5000)
    expect(script.told).toEqual([])
    expect(asked(devices)).toEqual({ "/dev/new": "waiting" })
    state.may = true
    vi.advanceTimersByTime(2500)
    expect(script.told).toHaveLength(1)
    script.says({ asked: "/dev/new", said: "" })
    expect(devices.list()[0]).toMatchObject({ asked: "done", running: null })
    // an agent at work again, and done: it may have written something else to it
    state.may = false
    vi.advanceTimersByTime(1000)
    state.may = true
    vi.advanceTimersByTime(2500)
    expect(script.told).toHaveLength(2)
    devices.rest()
  })

  it("asks a board once, though it restarts and is off USB for a moment, over and over", () => {
    const { script, devices, state } = watching()
    script.says({ ports: [] })
    script.says({ ports: [port("/dev/new")] })
    vi.advanceTimersByTime(2500)
    expect(script.told).toHaveLength(1)
    // a new board, with nothing on it: it restarts, and is off USB for a moment
    script.says({ ports: [] })
    script.says({
      asked: "/dev/new",
      said: "invalid header: 0xffffffff\r\n",
      error: "device disconnected",
    })
    // still said to be there, as it will be in a moment
    expect(devices.list()).toMatchObject([{ asked: "done", blank: true }])
    const told = state.tolds.length
    script.says({ ports: [port("/dev/new")] })
    expect(asked(devices)).toEqual({ "/dev/new": "done" })
    for (let round = 0; round < 3; round++) {
      vi.advanceTimersByTime(2000)
      script.says({ ports: [] })
      vi.advanceTimersByTime(500)
      script.says({ ports: [port("/dev/new")] })
    }
    // never asked again, and nothing new to tell of it meanwhile
    expect(script.told).toHaveLength(1)
    expect(state.tolds).toHaveLength(told)
    // one that stays away is gone from the map soon, and forgotten: plugged in again, it
    // is asked
    script.says({ ports: [] })
    vi.advanceTimersByTime(2000)
    expect(devices.list()).toEqual([])
    expect(state.tolds.at(-1)).toEqual([])
    vi.advanceTimersByTime(2000)
    script.says({ ports: [port("/dev/new")] })
    vi.advanceTimersByTime(2500)
    expect(script.told).toHaveLength(2)
    devices.rest()
  })

  it("asks one at a time, and forgets them all where the script ends", () => {
    const { script, devices, state } = watching()
    script.says({ ports: [] })
    script.says({ ports: [port("/dev/a"), port("/dev/b")] })
    vi.advanceTimersByTime(2500)
    expect(script.told).toEqual([JSON.stringify({ ask: "/dev/a" })])
    script.says({ asked: "/dev/a", said: "" })
    vi.advanceTimersByTime(600)
    expect(script.told).toHaveLength(2)
    script.ends()
    expect(devices.list()).toEqual([])
    expect(state.tolds.at(-1)).toEqual([])
    devices.rest()
  })

  it("asks a board that does not say what it runs for its chip, once, and no other meanwhile", async () => {
    const { script, devices, state } = watching()
    script.says({ ports: [] })
    script.says({
      ports: [port("/dev/new", 0x303a), port("/dev/other", 0x303a)],
    })
    vi.advanceTimersByTime(2500)
    expect(script.told).toEqual([JSON.stringify({ ask: "/dev/new" })])
    script.says({ asked: "/dev/new", said: "invalid header: 0xffffffff\r\n" })
    // known to be empty, and still being asked: which chip it is
    expect(state.probed).toEqual(["/dev/new"])
    expect(devices.list()[0]).toMatchObject({
      asked: "asking",
      blank: true,
      chip: null,
    })
    vi.advanceTimersByTime(2500)
    expect(script.told).toHaveLength(1)
    // it restarts as it is asked, and is off USB for a moment: still the one asked
    script.says({ ports: [port("/dev/other", 0x303a)] })
    script.says({
      ports: [port("/dev/new", 0x303a), port("/dev/other", 0x303a)],
    })
    expect(asked(devices)["/dev/new"]).toBe("asking")
    state.answer[0](
      "Chip type:          ESP32-S3 (QFN56) (revision v0.2)\nFeatures:           Wi-Fi, Embedded Flash 4MB (XMC), Embedded PSRAM 2MB (AP_3v3)\nDetected flash size: 4MB\n"
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(devices.list()[0]).toMatchObject({
      asked: "done",
      chip: { family: "esp32s3", flash: 4, psram: 2 },
    })
    expect(state.tolds.at(-1)?.[0].chip).toEqual({
      family: "esp32s3",
      flash: 4,
      psram: 2,
    })
    // then the next is asked: one that says what it runs is not asked for its chip
    vi.advanceTimersByTime(600)
    expect(script.told.at(-1)).toBe(JSON.stringify({ ask: "/dev/other" }))
    script.says({
      asked: "/dev/other",
      said: "enclose! talk-mic 1.0.0 A abc\r\n",
    })
    expect(state.probed).toHaveLength(1)
    // asked again after an agent has been at work, its chip is still known: not read again
    state.may = false
    vi.advanceTimersByTime(600)
    state.may = true
    vi.advanceTimersByTime(3000)
    script.says({ asked: "/dev/new", said: "" })
    expect(state.probed).toHaveLength(1)
    expect(devices.list()[0]).toMatchObject({
      asked: "done",
      chip: { flash: 4 },
    })
    devices.rest()
  })

  it("remembers the chip of a board it knows by its own name on USB, plugged in again", async () => {
    const { script, devices, state } = watching()
    const board = { ...port("/dev/new", 0x303a), serial: "AC:27:6E:D0:2B:A8" }
    script.says({ ports: [] })
    script.says({ ports: [board] })
    vi.advanceTimersByTime(2500)
    script.says({ asked: "/dev/new", said: "" })
    state.answer[0](
      "Chip type:          ESP32-S3\nFeatures:           Wi-Fi\nDetected flash size: 8MB\n"
    )
    await vi.advanceTimersByTimeAsync(0)
    // written to, it was off USB a good while: it is back, and says what it runs now
    script.says({ ports: [] })
    vi.advanceTimersByTime(6000)
    expect(devices.list()).toEqual([])
    script.says({ ports: [board] })
    expect(devices.list()[0]).toMatchObject({
      chip: { family: "esp32s3", flash: 8, psram: 0 },
    })
    vi.advanceTimersByTime(2500)
    script.says({
      asked: "/dev/new",
      said: "enclose! talk-mic 1.0.0 A abc\r\n",
    })
    expect(state.probed).toHaveLength(1)
    expect(devices.list()[0]).toMatchObject({
      running: { name: "talk-mic" },
      chip: { flash: 8 },
    })
    devices.rest()
  })

  it("leaves the chip of a board alone while an agent is at work, and of one that is none of the app's", async () => {
    const { script, devices, state } = watching()
    script.says({ ports: [] })
    // (plugged in just now, so asked what it runs: but a printer's kind of port)
    script.says({ ports: [port("/dev/printer")] })
    vi.advanceTimersByTime(2500)
    script.says({ asked: "/dev/printer", said: "" })
    expect(state.probed).toEqual([])
    expect(asked(devices)).toEqual({ "/dev/printer": "done" })
    script.says({ ports: [port("/dev/printer"), port("/dev/new", 0x303a)] })
    vi.advanceTimersByTime(2500)
    // an agent begins as the board answers: its chip is not read under it
    state.may = false
    script.says({ asked: "/dev/new", said: "" })
    expect(state.probed).toEqual([])
    // one that is asked when watching stops is forgotten with the rest
    state.may = true
    vi.advanceTimersByTime(3000)
    script.says({ asked: "/dev/new", said: "" })
    expect(state.probed).toEqual(["/dev/new"])
    devices.rest()
    state.answer[0]("Chip type:          ESP32-S3\n")
    await vi.advanceTimersByTimeAsync(0)
    expect(devices.list()).toEqual([])
  })
})
