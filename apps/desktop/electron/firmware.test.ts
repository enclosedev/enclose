import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  decideFlag,
  findFirmware,
  firmwareCounted,
  firmwareDoneSince,
  firmwareIn,
  sourceHash,
  writtenKinds,
} from "./firmware"

let root: string
const write = (file: string, content: unknown) => {
  const full = path.join(root, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(
    full,
    typeof content === "string" ? content : JSON.stringify(content)
  )
}
const read = (file: string) =>
  JSON.parse(fs.readFileSync(path.join(root, file), "utf8")) as {
    flags: { decision: string | null }[]
  }

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "enclose-firmware-"))
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const flag = {
  id: "add-i2c-pull-ups",
  title: "Add I2C pull-ups",
  why: "The sensor works on the bench, but may drop out in the cold.",
  severity: "risky",
  board: "2 resistors, 4.7k",
  firmware: "internal pull-ups for now",
  decision: null,
  done: false,
  raised: "2026-11-17T10:00:00.000Z",
  decided: null,
}

describe("firmwareIn", () => {
  it("finds each firmware with a firmware.json, and how it stands", () => {
    write("firmware/main/firmware.json", {
      version: "1.0.0",
      env: "device",
      board: { file: "pcb/main.circuit.tsx", chip: "U1", revision: "A" },
    })
    write("firmware/main/flags.json", { flags: [flag] })
    write("firmware/main/build/build.json", {
      ok: true,
      at: "2026-11-17T10:00:00.000Z",
      env: "device",
      version: "1.0.1-dev+abc",
      sourceHash: "abc",
      flash: { used: 1624, total: 32256 },
      errors: [],
    })
    write("firmware/main/build/flashed.json", {
      flashes: [
        { at: "a", ok: true, port: "/dev/old", version: "0.9.0" },
        {
          at: "b",
          ok: true,
          port: "/dev/cu.usb",
          hwid: "USB VID:PID=303A:1001 SER=F412FA6F3C2C LOCATION=1-1",
          version: "1.0.0",
        },
        // one that did not go through left the board as it was
        { at: "c", ok: false, port: "/dev/cu.usb", version: "1.0.1-dev+abc" },
      ],
    })
    write("firmware/main/src/main.cpp", "int main() {}\n")
    write("firmware/main/releases/1.0.0/manifest.json", {
      version: "1.0.0",
      sourceHash: sourceHash(path.join(root, "firmware/main")),
      compatible: ["A"],
      files: [],
    })
    write("firmware/main/releases/0.9.0/manifest.json", { version: "0.9.0" })
    write("firmware/broken/firmware.json", "{ not json")
    write("firmware/not-one/src/main.c", "")
    write("firmware/Upper/firmware.json", {})

    expect(findFirmware(root)).toEqual(["broken", "main"])
    const [broken, main] = firmwareIn(root)
    expect(broken.trouble).toBeTruthy()
    expect(main).toMatchObject({
      name: "main",
      version: "1.0.0",
      board: { chip: "U1", revision: "A" },
      build: { ok: true, flash: { used: 1624, total: 32256 } },
      tests: null,
      flags: [{ id: "add-i2c-pull-ups", decision: null }],
      flashed: { port: "/dev/cu.usb", version: "1.0.0" },
      // each that went through, oldest first
      // (with the board it was, where its USB serial number tells it from another)
      flashes: [
        { at: "a", version: "0.9.0", port: "/dev/old", usb: null },
        {
          at: "b",
          version: "1.0.0",
          port: "/dev/cu.usb",
          usb: "303a:1001:f412fa6f3c2c",
        },
      ],
      trouble: null,
    })
    // when it was last worked on: the latest of its code and of what the script wrote
    const worked = (file: string) =>
      fs.statSync(path.join(root, "firmware/main", file)).mtimeMs
    expect(main.touched).toBe(
      Math.max(
        worked("src/main.cpp"),
        worked("build/build.json"),
        worked("build/flashed.json")
      )
    )
    expect(broken.touched).toBeNull()
    // the kinds of board it was written to: what one plugged in may be asked for
    expect(writtenKinds(root)).toEqual(["303a:1001"])
    expect(main.releases.map((one) => one.version)).toEqual(["0.9.0", "1.0.0"])
    // its code is what 1.0.0 was built from; changed, it is a draft of the next
    expect(main.now).toBe("1.0.0")
    expect(broken.now).toBeNull()
    write("firmware/main/src/main.cpp", "int main() { return 1; }\n")
    const changed = firmwareIn(root)[1]
    expect(changed.now).toBe(
      `1.0.1-dev+${sourceHash(path.join(root, "firmware/main")).slice(0, 8)}`
    )
  })

  it("calls a firmware never released a draft of 0.0.1", () => {
    write("firmware/main/firmware.json", { version: "0.0.0" })
    write("firmware/main/src/main.cpp", "int main() {}\n")
    expect(firmwareIn(root)[0].now).toMatch(/^0\.0\.1-dev\+[0-9a-f]{8}$/)
  })

  it("knows what was written to a board while the folder was another conversation's", () => {
    // the folder now: the firmware, released as 1.0.0, never written to a board from here
    write("firmware/main/firmware.json", { version: "1.0.0" })
    write("firmware/main/src/main.cpp", "int main() {}\n")
    const hash = sourceHash(path.join(root, "firmware/main"))
    write("firmware/main/releases/1.0.0/manifest.json", {
      version: "1.0.0",
      sourceHash: hash,
    })
    write("firmware/main/build/flashed.json", {
      flashes: [
        { at: "2026-12-02T10:00:00Z", port: "/dev/a", version: "0.9.0" },
      ],
    })
    expect(firmwareIn(root)[0].flashes).toHaveLength(1)
    // as another conversation left it: the same code written to a board as a draft,
    // before it was released; and the one the folder has too, which is not said twice
    write("kept/a/files/firmware/main/build/flashed.json", {
      flashes: [
        { at: "2026-12-02T10:00:00Z", port: "/dev/a", version: "0.9.0" },
        {
          at: "2026-12-02T12:00:00Z",
          ok: true,
          port: "/dev/cu.usb",
          hwid: "USB VID:PID=303A:1001 SER=F412FA6F3C2C LOCATION=1-1",
          version: `1.0.0-dev+${hash.slice(0, 8)}`,
          sourceHash: hash,
        },
        // a draft of other code is a draft still
        {
          at: "2026-12-02T11:00:00Z",
          port: "/dev/cu.usb",
          version: "1.0.0-dev+0000aaaa",
          sourceHash: "0000aaaa",
        },
      ],
    })
    write("kept/b/files/model.py", "")
    const [main] = firmwareIn(root, [
      path.join(root, "kept/a/files"),
      path.join(root, "kept/b/files"),
      path.join(root, "kept/none/files"),
    ])
    // all of them, oldest first: and the draft that was released as it was is the release
    expect(main.flashes).toEqual([
      {
        at: "2026-12-02T10:00:00Z",
        version: "0.9.0",
        port: "/dev/a",
        usb: null,
      },
      {
        at: "2026-12-02T11:00:00Z",
        version: "1.0.0-dev+0000aaaa",
        port: "/dev/cu.usb",
        usb: null,
      },
      {
        at: "2026-12-02T12:00:00Z",
        version: "1.0.0",
        port: "/dev/cu.usb",
        usb: "303a:1001:f412fa6f3c2c",
      },
    ])
    expect(main.flashed).toMatchObject({
      at: "2026-12-02T12:00:00Z",
      version: "1.0.0",
    })
  })

  it("finds none in a folder that has none", () => {
    expect(firmwareIn(root)).toEqual([])
  })
})

describe("decideFlag", () => {
  it("writes down what the user decided", () => {
    write("firmware/main/firmware.json", {})
    write("firmware/main/flags.json", { flags: [flag] })
    expect(decideFlag(root, "main", flag.id, "firmware")).toEqual({ ok: true })
    expect(read("firmware/main/flags.json").flags[0].decision).toBe("firmware")
    expect(decideFlag(root, "main", "nothing", "board").ok).toBe(false)
    expect(decideFlag(root, "../main", flag.id, "board").ok).toBe(false)
  })
})

describe("firmwareDoneSince and firmwareCounted", () => {
  it("count what a turn did with the firmware", () => {
    write("firmware/main/firmware.json", {})
    write(
      "firmware/main/build/log.jsonl",
      [
        { at: "2026-11-17T09:00:00.000Z", action: "build", ok: true },
        { at: "2026-11-17T10:01:00.000Z", action: "build", ok: false },
        { at: "2026-11-17T10:02:00.000Z", action: "build", ok: true },
        { at: "2026-11-17T10:03:00.000Z", action: "test", ok: true },
        { at: "2026-11-17T10:04:00.000Z", action: "flash", ok: true },
        { at: "2026-11-17T10:05:00.000Z", action: "flag", ok: true },
      ]
        .map((one) => JSON.stringify(one))
        .join("\n") + "\n"
    )
    const done = firmwareDoneSince(root, Date.parse("2026-11-17T10:00:00.000Z"))
    expect(firmwareCounted(done)).toEqual({
      builds: 2,
      failed: 1,
      tests: 1,
      checks: 0,
      flashes: 1,
      monitors: 0,
      releases: 0,
      discards: 0,
      flags: 1,
      imported: 0,
    })
    expect(firmwareCounted([])).toBeNull()
  })
})
