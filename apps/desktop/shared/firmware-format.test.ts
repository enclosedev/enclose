import { describe, expect, it } from "vitest"

import {
  codeVersion,
  compareVersions,
  draftOf,
  nextVersion,
  decided,
  doneSince,
  readBuild,
  readConfig,
  readFlags,
  readRelease,
  releasesIn,
  releaseTag,
} from "./firmware-format"

const flag = {
  id: "move-the-led-off-gpio12",
  title: "Move the LED off GPIO12",
  why: "That pin picks the boot mode: the board may not start.",
  severity: "breaks",
  board: "move 1 trace",
  firmware: null,
  decision: null,
  done: false,
  raised: "2026-11-17T10:00:00.000Z",
  decided: null,
}

describe("readConfig", () => {
  it("reads a firmware's settings, with what is left out as it is taken to be", () => {
    expect(
      readConfig({
        version: "1.2.0",
        env: "device",
        board: { file: "pcb/main.circuit.tsx", chip: "U1", revision: "B" },
      })
    ).toEqual({
      version: "1.2.0",
      env: "device",
      board: { file: "pcb/main.circuit.tsx", chip: "U1", revision: "B" },
      imported: null,
    })
    expect(readConfig({ version: "one", board: { file: "x" } })).toEqual({
      version: "0.0.0",
      env: "device",
      board: null,
      imported: null,
    })
    expect(() => readConfig([])).toThrow()
  })
})

describe("readFlags", () => {
  it("reads each flag, and leaves out one that says too much to be read in a glance", () => {
    const flags = readFlags({
      flags: [
        flag,
        {
          ...flag,
          id: "long",
          title: "A title that goes on for far too many words",
        },
        { ...flag, id: "decided", decision: "board", done: true },
        "nonsense",
      ],
    })
    expect(flags.map((one) => one.id)).toEqual([
      "move-the-led-off-gpio12",
      "decided",
    ])
    expect(flags[0]).toMatchObject({ decision: null, done: false, pin: null })
    expect(flags[1]).toMatchObject({ decision: "board", done: true })
    expect(readFlags(null)).toEqual([])
  })
})

describe("decided", () => {
  const now = new Date("2026-11-17T12:00:00.000Z")

  it("writes down what the user decided, and keeps all else as it was", () => {
    const written = { flags: [flag, { ...flag, id: "other" }], kept: 1 }
    const next = decided(written, flag.id, "board", now)
    expect(next.ok).toBe(true)
    if (!next.ok) return
    expect(next.written.kept).toBe(1)
    expect(readFlags(next.written)[0]).toMatchObject({
      decision: "board",
      decided: "2026-11-17T12:00:00.000Z",
      done: false,
    })
    expect(readFlags(next.written)[1].decision).toBeNull()
  })

  it("has a flag left as it is done with at once", () => {
    const next = decided({ flags: [flag] }, flag.id, "leave", now)
    expect(next.ok && readFlags(next.written)[0].done).toBe(true)
  })

  it("will not have a firmware fix where there is none, nor change what was carried out", () => {
    expect(decided({ flags: [flag] }, flag.id, "firmware", now)).toEqual({
      ok: false,
      why: "It has no way round it in firmware.",
    })
    const done = { ...flag, decision: "board", done: true }
    expect(decided({ flags: [done] }, flag.id, "leave", now).ok).toBe(false)
    expect(decided({ flags: [flag] }, "nothing", "leave", now).ok).toBe(false)
    expect(decided(null, flag.id, "leave", now).ok).toBe(false)
  })
})

describe("readBuild and readRelease", () => {
  it("read what the kit wrote down, and nothing that is not that", () => {
    expect(
      readBuild({
        ok: false,
        at: "2026-11-17T10:00:00.000Z",
        env: "device",
        version: "1.0.1-dev+abc",
        sourceHash: "abc",
        ram: { used: 190, total: 2048 },
        flash: null,
        errors: [{ file: "src/main.cpp", line: 8, message: "oops" }],
        warnings: 2,
      })
    ).toMatchObject({
      ok: false,
      ram: { used: 190, total: 2048 },
      flash: null,
      errors: [{ file: "src/main.cpp", line: 8, message: "oops" }],
    })
    expect(readBuild({})).toBeNull()
    expect(
      readRelease({
        version: "1.0.0",
        compatible: ["A", 3, "B"],
        files: [
          { name: "firmware.bin", size: 10, sha256: "f00" },
          { name: "x" },
        ],
      })
    ).toMatchObject({
      version: "1.0.0",
      compatible: ["A", "B"],
      files: [{ name: "firmware.bin", size: 10, sha256: "f00" }],
    })
    expect(readRelease({ version: "latest" })).toBeNull()
  })
})

describe("releasesIn", () => {
  it("finds the releases a commit adds, by their manifests", () => {
    expect(
      releasesIn([
        "A\tfirmware/main/releases/1.2.0/manifest.json",
        "A\tfirmware/main/releases/1.2.0/firmware.bin",
        "M\tfirmware/main/releases/1.1.0/manifest.json",
        "A\tfirmware/motor/releases/2.0.0-rc.1/manifest.json",
        "A\tfirmware/main/original/releases/1.0.0/manifest.json",
        "A\tfirmware/Main/releases/1.0.0/manifest.json",
      ])
    ).toEqual([
      { firmware: "main", version: "1.2.0" },
      { firmware: "motor", version: "2.0.0-rc.1" },
    ])
    expect(releaseTag("main", "1.2.0")).toBe("firmware/main/v1.2.0")
  })
})

describe("doneSince", () => {
  it("reads what the kit did after a time, past a line half written", () => {
    const log = [
      '{"at":"2026-11-17T10:00:00.000Z","action":"build","ok":true}',
      '{"at":"2026-11-17T11:00:00.000Z","action":"build","ok":false}',
      '{"at":"2026-11-17T11:30:00.000Z","action":"flash"}',
      '{"at":"2026-11-17T11:4',
    ].join("\n")
    expect(doneSince(log, Date.parse("2026-11-17T10:30:00.000Z"))).toEqual([
      {
        at: Date.parse("2026-11-17T11:00:00.000Z"),
        action: "build",
        ok: false,
      },
      { at: Date.parse("2026-11-17T11:30:00.000Z"), action: "flash", ok: true },
    ])
  })

  it("keeps what a flag was decided as", () => {
    const log =
      '{"at":"2026-11-17T12:00:00.000Z","action":"decide","ok":true,"decision":"board"}'
    expect(doneSince(log, 0)).toEqual([
      {
        at: Date.parse("2026-11-17T12:00:00.000Z"),
        action: "decide",
        ok: true,
        decision: "board",
      },
    ])
  })
})

describe("compareVersions", () => {
  it("puts a pre-release before what it leads to", () => {
    expect(compareVersions("1.2.0-rc.1", "1.2.0")).toBeLessThan(0)
    expect(compareVersions("1.10.0", "1.9.0")).toBeGreaterThan(0)
    expect(compareVersions("1.2.0", "1.2.0")).toBe(0)
  })
})

describe("a draft", () => {
  it("is the code since the last release, called for the version after it", () => {
    const releases = [
      {
        version: "1.4.0",
        at: "",
        sourceHash: "aaaa",
        compatible: [],
        files: [],
      },
    ]
    expect(nextVersion("1.4.0")).toBe("1.4.1")
    expect(codeVersion("1.4.0", "aaaa", releases)).toBe("1.4.0")
    expect(codeVersion("1.4.0", "3f2a9c1b77", releases)).toBe(
      "1.4.1-dev+3f2a9c1b"
    )
    expect(codeVersion("0.0.0", "beef0000aa", [])).toBe("0.0.1-dev+beef0000")
    expect(draftOf("1.4.1-dev+3f2a9c1b")).toBe("1.4.1")
    expect(draftOf("1.4.1")).toBeNull()
    expect(draftOf("2.0.0-rc.1")).toBeNull()
  })
})
