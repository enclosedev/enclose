import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { findBlender } from "./blender"

const made: string[] = []
const folder = () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), "blender-"))
  made.push(at)
  return at
}
const program = (at: string, mode = 0o755) => {
  fs.mkdirSync(path.dirname(at), { recursive: true })
  fs.writeFileSync(at, "")
  fs.chmodSync(at, mode)
  return at
}

afterEach(() => {
  for (const at of made.splice(0)) fs.rmSync(at, { recursive: true })
})

describe("findBlender", () => {
  it("finds Blender in the user's own Applications on a Mac", () => {
    const home = folder()
    const at = program(
      path.join(home, "Applications/Blender.app/Contents/MacOS/Blender")
    )
    // (where this Mac has Blender in /Applications, that is found first)
    const system = "/Applications/Blender.app/Contents/MacOS/Blender"
    expect(findBlender("darwin", home, "")).toBe(
      fs.existsSync(system) ? system : at
    )
  })

  it("finds a blender on the PATH, and only one that runs", () => {
    const home = folder()
    const off = folder()
    const on = folder()
    program(path.join(off, "blender"), 0o644)
    const at = program(path.join(on, "blender"))
    expect(findBlender("linux", home, [off, on].join(path.delimiter))).toBe(at)
  })

  it("says null where there is none", () => {
    expect(findBlender("linux", folder(), folder())).toBeNull()
  })
})
