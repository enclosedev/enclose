import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { triesOf } from "./boards"

// How the kit's board-try.mjs goes about its tries, with a stand-in for tscircuit whose
// board says how it is to come out.
const SCRIPT = path.join(import.meta.dirname, "../../../kit/board-try.mjs")

let dir: string
let project: string
beforeEach(() => {
  dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "enclose-board-try-"))
  )
  project = path.join(dir, "project")
  const bin = path.join(dir, "bin")
  const modules = path.join(dir, "npx", "node_modules")
  const write = (file: string, text: string, mode = 0o644) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text, { mode })
  }
  fs.mkdirSync(path.join(modules, ".bin"), { recursive: true })
  fs.mkdirSync(bin)
  fs.symlinkSync(process.execPath, path.join(bin, "node"))
  write(
    path.join(bin, "npx"),
    `#!/bin/sh\nshift 3\nPATH="${path.join(modules, ".bin")}:$PATH" exec "$@"\n`,
    0o755
  )
  write(
    path.join(modules, "tscircuit/package.json"),
    JSON.stringify({ name: "tscircuit", type: "module", main: "index.js" })
  )
  write(
    path.join(modules, "tscircuit/index.js"),
    "export class RootCircuit {}\n"
  )
  // each line of the board's file is something to do, in order
  write(
    path.join(modules, "tscircuit/cli.mjs"),
    `import fs from "node:fs"
const log = (what) => fs.appendFileSync(${JSON.stringify(path.join(dir, "log"))}, what + " " + process.pid + "\\n")
log("began")
const made = (more = []) => {
  fs.mkdirSync("dist/main", { recursive: true })
  fs.writeFileSync("dist/main/circuit.json", JSON.stringify([{ type: "pcb_board" }, ...more]))
}
const start = (n, of) => console.log(\`Autorouting <board#1 /> phase \${n}/\${of} start: connections=4, obstacles=8\`)
for (const line of fs.readFileSync("main.circuit.tsx", "utf8").split("\\n")) {
  if (line === "wait") await new Promise((resolve) => setTimeout(resolve, 400))
  if (line === "hang") { start(1, 1); await new Promise((resolve) => setTimeout(resolve, 60000)) }
  if (line === "routes") { start(1, 1); console.log("  phase 1/1 done: routed_traces=4"); made() }
  if (line.startsWith("jams")) {
    start(1, 1)
    console.log("  phase 1/1 error after 2.9s: No path for " + line.slice(5) + " (R1.pin2 to R2.pin1) after rerouting")
    made([{ type: "pcb_autorouting_error", message: "No path" }])
    process.exitCode = 1
  }
  if (line.startsWith("saves")) {
    const [, phase, what] = line.split(" ")
    const at = ".tscircuit/autorouting-artifacts/main-circuit-tsx-1a2b"
    fs.mkdirSync(at, { recursive: true })
    fs.writeFileSync(at + "/subcircuit_0-phase-" + phase + "-order-0.pcb-trace-paths.json", what)
  }
  if (line === "overlaps") { made([{ type: "pcb_placement_error", message: "R3 overlaps R4" }]); process.exitCode = 1 }
}
log("ended")
`
  )
  write(
    path.join(modules, "tsx/package.json"),
    JSON.stringify({ name: "tsx", type: "module" })
  )
  write(path.join(modules, "tsx/dist/loader.mjs"), "")
  write(path.join(project, "pcb/main.circuit.tsx"), "jams 3\n")
  write(path.join(project, "pcb/parts/one.tsx"), "export default 1\n")
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const start = (args: string[], job: string | null = "a job") =>
  spawn(process.execPath, [SCRIPT, "pcb/main.circuit.tsx", ...args], {
    cwd: project,
    env: {
      PATH: `${path.join(dir, "bin")}:/usr/bin:/bin`,
      HOME: dir,
      TMPDIR: dir,
      ...(job ? { ENCLOSE_JOB: job } : {}),
    },
  })
const run = (args: string[] = [], job?: string | null) =>
  new Promise<{ status: number | null; said: string }>((resolve) => {
    const child = start(args, job)
    let said = ""
    child.stdout.on("data", (chunk) => (said += chunk))
    child.stderr.on("data", (chunk) => (said += chunk))
    child.on("close", (status) => resolve({ status, said }))
  })
/** Ways the board might be, each written out of the project. */
const ways = (all: Record<string, string>) =>
  Object.entries(all).map(([name, text]) => {
    const file = path.join(dir, `${name}.tsx`)
    fs.writeFileSync(file, text)
    return file
  })
const tries = () => {
  const boards = path.join(dir, "enclose-boards")
  return path.join(boards, fs.readdirSync(boards)[0])
}
const log = () =>
  fs.readFileSync(path.join(dir, "log"), "utf8").trim().split("\n")
/** `count` ways that each jam, none like another. */
const jams = (count: number, from = 0) =>
  ways(
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `way${from + i}`,
        `jams 5\n// ${from + i}\n`,
      ])
    )
  )

describe.skipIf(process.platform === "win32")("board-try.mjs", () => {
  it("keeps count of a job's tries as the app reads them", async () => {
    const none = { rounds: 0, tries: 0, took: 0, routed: false }
    expect(triesOf("main", "a job", dir)).toEqual(none)
    await run(jams(2))
    expect(triesOf("main", "a job", dir)).toMatchObject({
      rounds: 1,
      tries: 2,
      routed: false,
    })
    await run(["--changed", "more room", ...ways({ good: "routes\n" })])
    const had = triesOf("main", "a job", dir)
    expect(had).toMatchObject({ rounds: 2, tries: 3, routed: true })
    expect(had.took).toBeGreaterThan(0)
    // (and not another job's, nor another board's)
    expect(triesOf("main", "another job", dir)).toEqual(none)
    expect(triesOf("power", "a job", dir)).toEqual(none)
  })

  it("says where the router stopped, and keeps the way that routed", async () => {
    const [near, good] = ways({ near: "jams 1\n", good: "routes\n" })
    const first = await run()
    expect(first.status).toBe(1)
    expect(first.said).toContain("No path for 3 (R1.pin2 to R2.pin1)")
    expect(first.said).toContain("9 tries and 44 minutes are left")
    const second = await run([near, good])
    expect(second.status).toBe(0)
    expect(
      fs.readFileSync(path.join(tries(), "best/main.circuit.tsx"), "utf8")
    ).toBe("routes\n")
    // the project is as it was
    expect(fs.readdirSync(path.join(project, "pcb")).sort()).toEqual([
      "main.circuit.tsx",
      "parts",
    ])
  })

  it("keeps what the best one's finished phases laid, and no other's", async () => {
    const routes = () => path.join(tries(), "best/routes")
    const [saves, worse, good] = ways({
      saves: "saves 0 [1]\nsaves 1 [2]\njams 2\n",
      worse: "saves 0 [3]\njams 9\n",
      good: "routes\n",
    })
    const first = await run([saves])
    expect(first.said).toContain(routes())
    expect(fs.readdirSync(routes()).sort()).toEqual([
      "phase-0.json",
      "phase-1.json",
    ])
    await run([worse])
    expect(fs.readFileSync(path.join(routes(), "phase-0.json"), "utf8")).toBe(
      "[1]"
    )
    const last = await run([good])
    expect(last.said).not.toContain(routes())
    expect(fs.existsSync(routes())).toBe(false)
  })

  it("routes two at once at the most, in the same folders, and leaves no copies", async () => {
    await run(
      ways(
        Object.fromEntries(
          Array.from({ length: 5 }, (_, i) => [`w${i}`, `wait\njams 2\n//${i}`])
        )
      )
    )
    let at = 0
    let most = 0
    for (const line of log()) {
      at += line.startsWith("began") ? 1 : -1
      most = Math.max(most, at)
    }
    expect(log()).toHaveLength(10)
    expect(most).toBeLessThanOrEqual(2)
    expect(
      fs
        .readdirSync(tries())
        .filter((name) => !/^try-[12]$/.test(name))
        .sort()
    ).toEqual(["best", "tries.json"])
  })

  it("does not count what never got to its routing, or was tried just so before", async () => {
    const [over] = ways({ over: "overlaps\n" })
    expect((await run([over])).said).toContain("R3 overlaps R4")
    await run()
    const again = await run()
    expect(again.said).toContain("tried already")
    expect(again.said).toContain("9 tries")
  })

  it("tries it no more once it has had its tries, until it is changed, and that only twice", async () => {
    const out = await run(jams(11))
    expect(out.said).toContain("only 10 more: way10.tsx")
    expect(out.said).toContain("Change what stands in its way")
    const refused = await run(jams(1, 20))
    expect(refused.status).toBe(2)
    expect(refused.said).toContain("has had 10 tries")
    const began = log().length
    await run(["--changed", "six layers", ...jams(10, 30)])
    const last = await run(["--changed", "a bigger board", ...jams(10, 50)])
    expect(last.said).toContain("Stop here: leave the board unfinished")
    expect(log().length).toBe(began + 40)
    const over = await run(["--changed", "again", ...jams(1, 70)])
    expect(over.status).toBe(2)
    expect(over.said).toContain("Stop here")
    // another job on the board has tries of its own
    expect((await run([], "another job")).status).toBe(1)
  }, 30_000)

  it("ends one that takes longer than it is given", async () => {
    fs.writeFileSync(path.join(project, "pcb/main.circuit.tsx"), "hang\n")
    const { status, said } = await run(["--minutes", "0.02"])
    expect(status).toBe(1)
    expect(said).toContain("not done in its 0 minutes")
  })

  it("is run once at a time, and ends what it is routing when it is ended", async () => {
    fs.writeFileSync(path.join(project, "pcb/main.circuit.tsx"), "hang\n")
    const child = start([])
    const began = path.join(dir, "log")
    await expect
      .poll(() => fs.existsSync(began), { timeout: 10_000 })
      .toBe(true)
    const second = await run()
    expect(second.status).toBe(2)
    expect(second.said).toContain("being tried already")
    const pid = Number(log()[0].split(" ")[1])
    child.kill()
    await expect
      .poll(
        () => {
          try {
            return process.kill(pid, 0)
          } catch {
            return false
          }
        },
        { timeout: 5_000 }
      )
      .toBe(false)
  })
})
