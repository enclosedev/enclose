import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { Ignored } from "./ignored"

describe("Ignored", () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true })
  })
  const kept = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ignored-"))
    dirs.push(dir)
    return path.join(dir, "devices-ignored.json")
  }

  it("keeps the boards ignored in each project, and shows one again", () => {
    const file = kept()
    const ignored = new Ignored(file)
    expect(ignored.of("clock")).toEqual([])
    ignored.set("clock", "303a:1001:44bd8de1c3b8", true)
    ignored.set("clock", "303a:1001:44bd8de1c3b8", true)
    ignored.set("clock", "1a86:7523", true)
    expect(new Ignored(file).of("clock")).toEqual([
      "303a:1001:44bd8de1c3b8",
      "1a86:7523",
    ])
    expect(ignored.of("mic")).toEqual([])
    ignored.set("clock", "303a:1001:44bd8de1c3b8", false)
    ignored.set("clock", "1a86:7523", false)
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({})
  })

  it("reads what it cannot make sense of as nothing ignored", () => {
    const file = kept()
    fs.writeFileSync(file, "not json")
    expect(new Ignored(file).of("clock")).toEqual([])
    fs.writeFileSync(file, JSON.stringify({ clock: ["a", 3, null] }))
    expect(new Ignored(file).of("clock")).toEqual(["a"])
  })
})
