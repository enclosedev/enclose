import { describe, expect, it } from "vitest"

import {
  chipFits,
  chipOfDesign,
  chipOfPart,
  chipOfProbe,
  chipSaid,
  connections,
  firmwareKey,
  ignoreKey,
  partOfChip,
  readSaid,
  saidBlank,
  usbKey,
  usbKind,
  usbName,
  usbOfHwid,
  type PluggedBoard,
} from "./devices-format"
import type { MapFirmware, MapProject } from "./map-format"

describe("readSaid", () => {
  it("reads what a board says it runs: its answer, or the first line of its log", () => {
    expect(
      readSaid(
        "junk\r\nenclose! talk-speaker 1.2.1-dev+3f2a9c1b A 3f2a9c1b6d0e4a7f\r\n"
      )
    ).toEqual({
      name: "talk-speaker",
      version: "1.2.1-dev+3f2a9c1b",
      revision: "A",
      source: "3f2a9c1b6d0e4a7f",
    })
    expect(
      readSaid(
        "rst:0x1 (POWERON)\n[I] enclose: talk-mic 0.0.1, board revision ?, source unknown\n[I] enclose: started after power on\n"
      )
    ).toEqual({
      name: "talk-mic",
      version: "0.0.1",
      revision: null,
      source: null,
    })
    expect(readSaid("[I] enclose: started after power on\n")).toBeNull()
    expect(readSaid("echo:Unknown command: enclose?")).toBeNull()
    expect(readSaid(null)).toBeNull()
    // a chip with nothing on it says so, over and over
    expect(
      saidBlank("invalid header: 0xffffffff\r\ninvalid header: 0xff")
    ).toBe(true)
    expect(saidBlank("[I] enclose: started after power on")).toBe(false)
  })
})

describe("usbKey", () => {
  it("knows a board by its USB serial number only where that is its own", () => {
    const port = { vid: 0x303a, pid: 0x1001 }
    expect(usbKind(port)).toBe("303a:1001")
    expect(usbKey({ ...port, serial: "F4:12:FA:6F:3C:2C" })).toBe(
      "303a:1001:f4:12:fa:6f:3c:2c"
    )
    // what the chip of the port says of every board alike
    expect(usbKey({ vid: 0x10c4, pid: 0xea60, serial: "0001" })).toBeNull()
    expect(usbKey({ vid: 0x0403, pid: 0x6001, serial: "00000000" })).toBeNull()
    expect(usbKey({ ...port, serial: null })).toBeNull()
    // and as the app's script wrote it down, from what PlatformIO says of the port
    expect(
      usbOfHwid("USB VID:PID=303A:1001 SER=F4:12:FA:6F:3C:2C LOCATION=1-1")
    ).toEqual({ kind: "303a:1001", key: "303a:1001:f4:12:fa:6f:3c:2c" })
    expect(usbOfHwid("USB VID:PID=10C4:EA60 SER=0001 LOCATION=1-1")).toEqual({
      kind: "10c4:ea60",
      key: null,
    })
    // what it is, in a few words: the chip itself, or only what gives the board its port
    expect(usbName({ ...port, product: "USB JTAG/serial debug unit" })).toBe(
      "ESP32, its own USB"
    )
    expect(usbName({ vid: 0x10c4, pid: 0xea60, product: "CP2102N" })).toBe(
      "CP210x USB serial"
    )
    expect(usbName({ vid: 0x1234, pid: 1, product: "Some board" })).toBe(
      "Some board"
    )
    expect(usbOfHwid("n/a")).toBeNull()
    expect(usbOfHwid(null)).toBeNull()
  })
})

const firmware = (
  name: string,
  boards: MapFirmware["boards"] = [],
  part: string | null = null
): MapFirmware => ({
  name,
  bench: [],
  version: "1.0.0",
  released: true,
  now: "1.0.0",
  releases: ["1.0.0"],
  built: {},
  board: "main",
  chip: "U1",
  part,
  builtFor: null,
  build: null,
  flashed: null,
  flashedRelease: null,
  flashedDraft: null,
  touched: null,
  benchTouched: null,
  boards,
  undecided: 0,
  trouble: null,
})
const project = (id: string, all: MapFirmware[]): MapProject => ({
  id,
  name: id,
  version: null,
  here: id === "speaker",
  model: id,
  boards: [],
  firmware: all,
  links: [],
  ignored: [],
})
const plugged = (given: Partial<PluggedBoard> = {}): PluggedBoard => ({
  port: "/dev/cu.usbmodem1101",
  vid: 0x303a,
  pid: 0x1001,
  serial: "F412FA6F3C2C",
  product: "USB JTAG/serial debug unit",
  running: null,
  asked: "done",
  since: Date.parse("2026-12-01T10:00:00Z"),
  blank: false,
  chip: null,
  denied: false,
  ...given,
})
const usb = "303a:1001:f412fa6f3c2c"
/** A board as a card has it. */
const seen = (board: PluggedBoard) => ({
  port: board.port,
  vid: board.vid,
  pid: board.pid,
  serial: board.serial,
  product: board.product,
  blank: board.blank,
  chip: board.chip,
  denied: board.denied,
})
const says = (name: string, version = "1.0.0") => ({
  name,
  version,
  revision: null,
  source: null,
})

describe("connections", () => {
  const map = (speaker: MapFirmware[], mic: MapFirmware[] = []) => ({
    group: "AI Speaker",
    projects: [project("speaker", speaker), project("mic", mic)],
  })
  const of = (
    found: ReturnType<typeof connections>,
    at: string,
    name: string
  ) => found.get(firmwareKey(at, name))

  it("has nothing plugged in, of every firmware", () => {
    const found = connections(map([firmware("talk-speaker")]), [])
    expect(of(found, "speaker", "talk-speaker")).toEqual({ state: "none" })
  })

  it("takes a board at its word: it is the firmware's it says it runs", () => {
    const found = connections(
      map([firmware("talk-speaker")], [firmware("talk-mic")]),
      [plugged({ running: says("talk-mic", "0.0.2-dev+abc") })]
    )
    expect(of(found, "mic", "talk-mic")).toEqual({
      state: "connected",
      board: seen(plugged()),
      version: "0.0.2-dev+abc",
      running: true,
    })
    // and no other's: nor a board no one knows
    expect(of(found, "speaker", "talk-speaker")).toEqual({ state: "none" })
  })

  it("knows one that does not say by the firmware last written to it", () => {
    const found = connections(
      map(
        [
          firmware("talk-speaker", [
            { usb, port: "/dev/was", at: "2026-11-01", version: "0.9.0" },
          ]),
        ],
        [
          firmware("talk-mic", [
            {
              usb: "303a:1001:other-board",
              port: "/dev/was",
              at: "2026-11-30",
              version: "0.0.1",
            },
            { usb, port: "/dev/was", at: "2026-11-20", version: "0.0.1" },
          ]),
        ]
      ),
      [plugged()]
    )
    expect(of(found, "mic", "talk-mic")).toEqual({
      state: "connected",
      board: seen(plugged()),
      version: "0.0.1",
      running: false,
    })
    expect(of(found, "speaker", "talk-speaker")).toEqual({ state: "none" })
  })

  it("tells two firmware of one name apart by the one written to the board", () => {
    const found = connections(
      map(
        [firmware("main")],
        [
          firmware("main", [
            { usb, port: "/dev/was", at: "2026-11-20", version: "1.0.0" },
          ]),
        ]
      ),
      [plugged({ running: says("main") })]
    )
    expect(of(found, "mic", "main")?.state).toBe("connected")
    expect(of(found, "speaker", "main")?.state).toBe("none")
  })

  it("knows one with nothing of its own on USB by its not having been pulled out since it was written to", () => {
    const blank = plugged({ port: "/dev/cu.usbserial-0001", serial: "0001" })
    const wrote = (at: string) =>
      map([
        firmware("talk-speaker", [
          { usb: null, port: "/dev/cu.usbserial-0001", at, version: "1.0.0" },
        ]),
      ])
    expect(
      of(
        connections(wrote("2026-12-01T10:05:00Z"), [blank]),
        "speaker",
        "talk-speaker"
      )
    ).toEqual({
      state: "connected",
      board: seen(blank),
      version: "1.0.0",
      running: false,
    })
    // plugged in after it was written: it could be another board like it
    expect(
      of(
        connections(wrote("2026-12-01T09:00:00Z"), [blank]),
        "speaker",
        "talk-speaker"
      )?.state
    ).toBe("unknown")
  })

  it("says a board no one knows is there, of each firmware it could be the board of", () => {
    const blank = plugged({
      port: "/dev/cu.usbserial-0001",
      serial: "0001",
      product: "CP2102",
    })
    const all = map([firmware("talk-speaker")], [firmware("talk-mic")])
    const found = connections(all, [blank])
    expect(of(found, "speaker", "talk-speaker")).toEqual({
      state: "unknown",
      boards: [seen(blank)],
      fits: false,
    })
    expect(of(found, "mic", "talk-mic")?.state).toBe("unknown")
    // while it is being asked what it runs
    expect(
      of(connections(all, [{ ...blank, asked: "asking" }]), "mic", "talk-mic")
    ).toEqual({ state: "checking", boards: [seen(blank)], fits: false })
    // and one that runs something not on the map is none of its business
    expect(
      of(
        connections(all, [{ ...blank, running: says("lamp") }]),
        "mic",
        "talk-mic"
      )
    ).toEqual({ state: "none" })
  })

  it("leaves a board the user ignored in a project out of its firmware's, and only its", () => {
    const board = plugged({ chip: { family: "esp32s3", flash: 8, psram: 0 } })
    const all = map([firmware("clock")], [firmware("talk-mic")])
    all.projects[0].ignored = [ignoreKey(board)]
    const found = connections(all, [board])
    expect(of(found, "speaker", "clock")).toEqual({
      state: "none",
      ignored: [seen(board)],
    })
    expect(of(found, "mic", "talk-mic")?.state).toBe("unknown")
    // one that says it runs the project's firmware is its board all the same
    expect(
      of(
        connections(all, [{ ...board, running: says("clock") }]),
        "speaker",
        "clock"
      )?.state
    ).toBe("connected")
    // one with no serial number is ignored by its kind, with every other like it
    expect(ignoreKey({ vid: 0x1a86, pid: 0x7523, serial: null })).toBe(
      "1a86:7523"
    )
    expect(ignoreKey(board)).toBe(usb)
  })

  it("never says an ESP32 is the board of a firmware whose board has another maker's chip", () => {
    // the clock's board has an ATtiny1614; the mic's ESP32-S3 is plugged in
    const all = map(
      [firmware("clock", [], "ATTINY1614-SSNR")],
      [firmware("talk-mic")]
    )
    const board = plugged({ chip: { family: "esp32s3", flash: 8, psram: 0 } })
    const found = connections(all, [board])
    expect(of(found, "speaker", "clock")).toEqual({
      state: "none",
      differs: [seen(board)],
    })
    expect(of(found, "mic", "talk-mic")?.state).toBe("unknown")
    // until its chip is read, it could still be the clock's (through an adapter)
    expect(
      of(connections(all, [{ ...board, chip: null }]), "speaker", "clock")
        ?.state
    ).toBe("unknown")
    expect(chipOfDesign("ATTINY1614-SSNR")?.family).toBe("attiny1614-ssnr")
    expect(chipOfDesign("ESP32-S3FN8")).toEqual(chipOfPart("ESP32-S3FN8"))
    expect(chipOfDesign(null)).toBeNull()
    expect(chipOfDesign(" ")).toBeNull()
  })

  it("says a board whose chip was read only of the firmware whose board is designed with it", () => {
    // the speaker's board has a module with 4 MB of flash and 2 MB of PSRAM, the mic's
    // the chip alone with 8 MB of flash: both an ESP32-S3 on its own USB
    const all = map(
      [firmware("talk-speaker", [], "ESP32-S3-MINI-1-N4R2")],
      [firmware("talk-mic", [], "ESP32-S3FN8")]
    )
    const board = plugged({
      blank: true,
      chip: { family: "esp32s3", flash: 4, psram: 2 },
    })
    const found = connections(all, [board])
    expect(of(found, "speaker", "talk-speaker")).toEqual({
      state: "unknown",
      boards: [seen(board)],
      fits: true,
    })
    expect(of(found, "mic", "talk-mic")).toEqual({
      state: "none",
      differs: [seen(board)],
    })
    // until its chip is read, it could be either's
    const unread = connections(all, [{ ...board, chip: null }])
    expect(of(unread, "speaker", "talk-speaker")).toMatchObject({
      state: "unknown",
      fits: false,
    })
    expect(of(unread, "mic", "talk-mic")?.state).toBe("unknown")
    // one that fits a board is not said of a firmware whose board's chip is not known:
    // but where it fits none that is known, it is still said of that one
    const some = (chip: PluggedBoard["chip"]) =>
      connections(
        map(
          [firmware("talk-speaker", [], "ESP32-S3-MINI-1-N4R2")],
          [firmware("talk-mic")]
        ),
        [{ ...board, chip }]
      )
    expect(of(some(board.chip), "mic", "talk-mic")).toEqual({ state: "none" })
    const other = some({ family: "esp32c3", flash: 4, psram: 0 })
    expect(of(other, "speaker", "talk-speaker")?.state).toBe("none")
    expect(of(other, "mic", "talk-mic")).toMatchObject({
      state: "unknown",
      fits: false,
    })
    // a board that says what it runs, or was written to, is known without its chip
    expect(
      of(
        connections(all, [{ ...board, running: says("talk-mic") }]),
        "mic",
        "talk-mic"
      )?.state
    ).toBe("connected")
  })
})

describe("chips", () => {
  it("reads the chip a board is designed with from its part number", () => {
    expect(chipOfPart("ESP32-S3-MINI-1-N4R2")).toEqual({
      family: "esp32s3",
      flash: 4,
      psram: 2,
    })
    expect(chipOfPart("ESP32-S3-WROOM-1-N16R8")).toEqual({
      family: "esp32s3",
      flash: 16,
      psram: 8,
    })
    expect(chipOfPart("ESP32-S3-MINI-1U-N8")).toEqual({
      family: "esp32s3",
      flash: 8,
      psram: 0,
    })
    expect(chipOfPart("esp32-c3-mini-1-h4")).toEqual({
      family: "esp32c3",
      flash: 4,
      psram: 0,
    })
    expect(chipOfPart("ESP32-WROOM-32E-N4")).toEqual({
      family: "esp32",
      flash: 4,
      psram: 0,
    })
    // the chip alone: its flash and PSRAM where they are in its package
    expect(chipOfPart("ESP32-S3FN8")).toEqual({
      family: "esp32s3",
      flash: 8,
      psram: 0,
    })
    expect(chipOfPart("ESP32-S3FH4R2")).toEqual({
      family: "esp32s3",
      flash: 4,
      psram: 2,
    })
    expect(chipOfPart("ESP32-S3R8")).toEqual({
      family: "esp32s3",
      flash: null,
      psram: 8,
    })
    expect(chipOfPart("ESP32-C3FH4")).toEqual({
      family: "esp32c3",
      flash: 4,
      psram: 0,
    })
    // a module whose name does not say what it has: only which chip
    expect(chipOfPart("ESP32-S3-WROOM-1")).toEqual({
      family: "esp32s3",
      flash: null,
      psram: null,
    })
    expect(chipOfPart("TPS63020DSJR")).toBeNull()
    expect(chipOfPart("ESP8266EX")).toBeNull()
    expect(chipOfPart(null)).toBeNull()
  })

  it("reads the chip on a board from what Espressif's tool says of it", () => {
    // (as it said of a real board, an ESP32-S3-MINI-1-N4R2 on its own USB)
    const said = [
      "esptool v5.4.0",
      "Connected to ESP32-S3 on /dev/cu.usbmodem201101:",
      "Chip type:          ESP32-S3 (QFN56) (revision v0.2)",
      "Features:           Wi-Fi, BT 5 (LE), Dual Core + LP Core, 240MHz, Embedded Flash 4MB (XMC), Embedded PSRAM 2MB (AP_3v3)",
      "Crystal frequency:  40MHz",
      "USB mode:           USB-Serial/JTAG",
      "MAC:                ac:27:6e:d0:2b:a8",
      "",
      "Flash Memory Information:",
      "=========================",
      "Manufacturer: 20",
      "Device: 4016",
      "Detected flash size: 4MB",
      "",
      "Hard resetting via RTS pin...",
    ].join("\n")
    expect(chipOfProbe(said)).toEqual({ family: "esp32s3", flash: 4, psram: 2 })
    // one with no PSRAM in it; and one it got only the kind of
    expect(
      chipOfProbe(
        "Chip type:          ESP32-C3 (QFN32) (revision v0.4)\r\nFeatures:           Wi-Fi, BT 5 (LE), Single Core, 160MHz\r\nDetected flash size: 4MB\r\n"
      )
    ).toEqual({ family: "esp32c3", flash: 4, psram: 0 })
    expect(chipOfProbe("Chip type:          ESP32 (revision v3.1)\n")).toEqual({
      family: "esp32",
      flash: null,
      psram: null,
    })
    expect(chipOfProbe("A fatal error occurred: Failed to connect")).toBeNull()
    expect(chipOfProbe(null)).toBeNull()
  })

  it("tells whether the chip on a board is the one a design names", () => {
    const found = { family: "esp32s3", flash: 4, psram: 2 }
    expect(chipFits(chipOfPart("ESP32-S3-MINI-1-N4R2"), found)).toBe(true)
    // another flash; another PSRAM; another chip
    expect(chipFits(chipOfPart("ESP32-S3FN8"), found)).toBe(false)
    expect(chipFits(chipOfPart("ESP32-S3-MINI-1-N4"), found)).toBe(false)
    expect(chipFits(chipOfPart("ESP32-C3-MINI-1-N4"), found)).toBe(false)
    // what a name does not say is not held against it
    expect(chipFits(chipOfPart("ESP32-S3-WROOM-1"), found)).toBe(true)
    expect(chipFits(chipOfPart("ESP32-S3R2"), found)).toBe(true)
    // PSRAM beside an older chip is not in what the tool says of it
    expect(
      chipFits(chipOfPart("ESP32-WROVER-E-N4R8"), {
        family: "esp32",
        flash: 4,
        psram: 0,
      })
    ).toBe(true)
    // no telling, of a part that is not a chip of theirs, or a board not asked
    expect(chipFits(null, found)).toBeNull()
    expect(chipFits(chipOfPart("ESP32-S3FN8"), null)).toBeNull()
  })

  it("says a chip in a few words, and finds a firmware's among its board's parts", () => {
    expect(chipSaid({ family: "esp32s3", flash: 4, psram: 2 })).toEqual({
      name: "ESP32-S3",
      has: "4 MB, 2 MB PSRAM",
    })
    expect(chipSaid({ family: "esp32", flash: 8, psram: 0 })).toEqual({
      name: "ESP32",
      has: "8 MB",
    })
    expect(chipSaid({ family: "esp32c6", flash: null, psram: null })).toEqual({
      name: "ESP32-C6",
      has: null,
    })
    const parts = {
      U1: "ESP32-S3FN8",
      U2: "TPS63020DSJR",
      C1: "CL05A105KA5NQNC",
    }
    expect(partOfChip(parts, "U1")).toBe("ESP32-S3FN8")
    // named by nothing, or by a name the board has not: the only chip of theirs on it
    expect(partOfChip(parts, null)).toBe("ESP32-S3FN8")
    expect(partOfChip(parts, "U9")).toBe("ESP32-S3FN8")
    expect(partOfChip({ ...parts, U3: "ESP32-C3FH4" }, null)).toBeNull()
    expect(partOfChip({}, "U1")).toBeNull()
  })
})
