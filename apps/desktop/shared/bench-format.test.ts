import { describe, expect, it } from "vitest"

import {
  BOARD_SECONDS,
  MOST_SHARED,
  SCRIPT_SECONDS,
  readTest,
  sharedRun,
  type BenchLine,
} from "./bench-format"

describe("a bench test's file", () => {
  it("reads a talk with the board", () => {
    expect(
      readTest("led", {
        name: "Cycle the LED",
        about: "Red, green, then blue",
        send: ["led cycle"],
        until: "led: done",
      })
    ).toEqual({
      id: "led",
      name: "Cycle the LED",
      about: "Red, green, then blue",
      kind: "board",
      send: ["led cycle"],
      until: "led: done",
      seconds: BOARD_SECONDS,
      run: null,
      watch: true,
      trouble: null,
    })
  })

  it("reads a script, watched unless it says not", () => {
    const tone = readTest("tone", {
      name: "Play a tone",
      about: "A second of 440 Hz, over Wi-Fi",
      run: ["{python}", "tone.py"],
      seconds: 20,
    })
    expect(tone).toMatchObject({
      kind: "script",
      run: ["{python}", "tone.py"],
      watch: true,
      seconds: 20,
      trouble: null,
    })
    expect(
      readTest("x", {
        name: "X",
        about: "y",
        run: ["node", "x.js"],
        watch: false,
      })
    ).toMatchObject({ watch: false, seconds: SCRIPT_SECONDS })
  })

  it("waits for the board to say something, with nothing sent", () => {
    expect(
      readTest("button", {
        name: "Press the button",
        about: "Waits for a press",
        until: "button: pressed",
        seconds: 30,
      }).trouble
    ).toBeNull()
  })

  it("says what is wrong with one, and still lists it", () => {
    const wrong = readTest("bad", {
      send: "led cycle",
      run: [],
      seconds: 9000,
    })
    expect(wrong.name).toBe("bad")
    const said = wrong.trouble?.toLowerCase()
    expect(said).toContain("no name")
    expect(said).toContain("send is to be a list")
    expect(said).toContain("run names no command")
    expect(said).toContain("seconds is to be")
    expect(readTest("nothing", { name: "N", about: "a" }).trouble).toContain(
      "neither sends"
    )
    expect(readTest("none", null).trouble).not.toBeNull()
    expect(
      readTest("out", { name: "O", about: "a", run: ["sh", "../../x.sh"] })
        .trouble
    ).toContain("outside bench/")
    expect(
      readTest("in", { name: "I", about: "a", run: ["sh", "lib/x.sh"] }).trouble
    ).toBeNull()
  })
})

describe("a run put with a message", () => {
  const line = (at: number, text: string): BenchLine => ({
    at,
    from: "board",
    text,
  })

  it("says when each line came, after the start, and who said it", () => {
    expect(
      sharedRun([
        { at: 1000, from: "app", text: "Began" },
        line(2500, "[I] led: red"),
      ])
    ).toBe("   0.0s app   Began\n   1.5s board [I] led: red")
  })

  it("keeps the last of a long run, and says what was left out", () => {
    const lines = Array.from({ length: 2000 }, (_, at) =>
      line(at, `line ${at} ${"x".repeat(40)}`)
    )
    const said = sharedRun(lines)
    expect(said.length).toBeLessThanOrEqual(MOST_SHARED)
    expect(said).toMatch(/^\(\d+ earlier lines left out\)/)
    expect(said.endsWith(`line 1999 ${"x".repeat(40)}`)).toBe(true)
  })
})
