import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"

import { afterEach, describe, expect, it } from "vitest"

import { belonging, endLeftovers, JOB_MARK } from "./leftovers"

const one = (pid: number, parent: number, marked = false) => ({
  pid,
  parent,
  marked,
})

describe("belonging", () => {
  // the system, a terminal, the app (100), and its agent (200)
  const around = [one(1, 0), one(50, 1), one(100, 50), one(101, 100)]

  it("has what is marked, and all that was started by it", () => {
    const all = [...around, one(200, 100, true), one(201, 200), one(202, 201)]
    expect(belonging(all, 100, false).sort()).toEqual([200, 201, 202])
  })

  it("has what was left on its own, and the shell that started it where that is hidden", () => {
    const all = [...around, one(300, 1), one(301, 300, true), one(302, 300)]
    expect(belonging(all, 100, false)).toEqual([301])
    expect(belonging(all, 100, true).sort()).toEqual([300, 301, 302])
  })

  it("never has the app, what it was started by, or what is not the agent's", () => {
    const all = [...around, one(200, 100, true), one(400, 1), one(401, 400)]
    expect(belonging(all, 100, true)).toEqual([200])
    // (even where the app itself was started by something marked)
    const within = all.map((each) =>
      each.pid === 50 ? { ...each, marked: true } : each
    )
    expect(belonging(within, 100, true)).toEqual([200])
  })
})

describe.skipIf(process.platform === "win32")("endLeftovers", () => {
  const started: number[] = []
  afterEach(() => {
    for (const pid of started.splice(0))
      try {
        process.kill(pid, "SIGKILL")
      } catch {
        // gone, as it should be
      }
  })
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  /** Something started on its own, left by what started it, as an agent's script does. */
  const left = (env: Record<string, string>, script: string) =>
    new Promise<number>((resolve) => {
      const inner = `const c = require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(script)}], { detached: true, stdio: "ignore" }); c.unref(); console.log(c.pid)`
      const child = spawn(process.execPath, ["-e", inner], {
        env: { ...process.env, ...env },
      })
      let said = ""
      child.stdout.on("data", (chunk) => (said += chunk))
      child.on("close", () => {
        started.push(Number(said))
        resolve(Number(said))
      })
    })

  it("ends what has the mark, though nothing is left that started it, and nothing else", async () => {
    const mark = randomUUID()
    const wait = "setTimeout(() => {}, 30000)"
    const [its, stubborn, another] = await Promise.all([
      left({ [JOB_MARK]: mark }, wait),
      left({ [JOB_MARK]: mark }, `process.on("SIGTERM", () => {}); ${wait}`),
      left({ [JOB_MARK]: randomUUID() }, wait),
    ])
    // (time for the one that will not go to say so)
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(await endLeftovers(mark)).toBe(2)
    expect([its, stubborn, another].map(alive)).toEqual([false, false, true])
  })

  it("finds nothing where nothing was left", async () => {
    expect(await endLeftovers(randomUUID())).toBe(0)
  })
})
