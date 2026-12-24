import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { Previews } from "./previews"

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "enclose-previews-"))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("Previews", () => {
  it("stops looking at a project's boards when the work on it is stopped", async () => {
    // in place of the script: it says which process it is, and goes on
    const script = path.join(dir, "board.mjs")
    const began = path.join(dir, "began")
    fs.writeFileSync(
      script,
      `import fs from "node:fs"
fs.appendFileSync(${JSON.stringify(began)}, process.pid + "\\n")
setTimeout(() => {}, 30000)
`
    )
    const pids = () =>
      fs.existsSync(began)
        ? fs.readFileSync(began, "utf8").split("\n").filter(Boolean).map(Number)
        : []
    const alive = (pid: number) => {
      try {
        return process.kill(pid, 0)
      } catch {
        return false
      }
    }
    const previews = new Previews({ script, working: () => true })
    try {
      previews.written("arm", dir, "main")
      await expect.poll(() => pids().length, { timeout: 5_000 }).toBe(1)
      // written again meanwhile, which would have it made again after
      previews.written("arm", dir, "main")
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      previews.stop("arm")
      await expect
        .poll(() => pids().some(alive), { timeout: 5_000 })
        .toBe(false)
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(pids()).toHaveLength(1)
    } finally {
      previews.close()
    }
  })
})
