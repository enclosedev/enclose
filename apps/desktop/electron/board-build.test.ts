import { execFileSync, spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

// How the kit's board.mjs starts tscircuit, with a stand-in for npx and for all that it
// fetches: the real ones are some hundreds of megabytes.
const SCRIPT = path.join(import.meta.dirname, "../../../kit/board.mjs")

let dir: string
let bin: string
let project: string
beforeEach(() => {
  dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "enclose-board-build-"))
  )
  bin = path.join(dir, "bin")
  project = path.join(dir, "project")
  const modules = path.join(dir, "npx", "node_modules")
  const write = (file: string, text: string, mode = 0o644) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text, { mode })
  }
  fs.mkdirSync(path.join(modules, ".bin"), { recursive: true })
  fs.mkdirSync(bin)
  fs.symlinkSync(process.execPath, path.join(bin, "node"))
  // npx -p <package> node -e <what to look for>: run with its packages on the PATH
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
    "export class RootCircuit { schematicDisabled = false }\n"
  )
  // tscircuit's command line: it reads the board, as the real one does, and says how it
  // was run, and whether the schematic is left out of what it was given to build with
  write(
    path.join(modules, "tscircuit/cli.mjs"),
    `import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
fs.writeFileSync(${JSON.stringify(path.join(dir, "pid"))}, String(process.pid))
await import(pathToFileURL(path.resolve("main.circuit.tsx")).href)
const own = await import(pathToFileURL(path.resolve("node_modules/tscircuit/index.mjs")).href)
if (process.env.HOLD) await new Promise((resolve) => setTimeout(resolve, 30000))
fs.mkdirSync("dist/main", { recursive: true })
fs.writeFileSync("dist/main/circuit.json", JSON.stringify([
  { type: "pcb_board", by: process.env.BY ?? "node", schematicless: new own.RootCircuit().schematicDisabled },
]))
`
  )
  // tsx: what has Node read a .tsx file
  write(
    path.join(modules, "tsx/package.json"),
    JSON.stringify({ name: "tsx", type: "module" })
  )
  const hooks = `export const load = (url, context, next) => url.endsWith(".tsx")
  ? { format: "module", source: "export default 1", shortCircuit: true }
  : next(url, context)`
  write(
    path.join(modules, "tsx/dist/loader.mjs"),
    `import { register } from "node:module"
register(${JSON.stringify(`data:text/javascript,${encodeURIComponent(hooks)}`)})
`
  )
  write(
    path.join(project, "pcb/main.circuit.tsx"),
    "export default () => <board />\n"
  )
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const env = (more: Record<string, string> = {}) => ({
  PATH: `${bin}:/usr/bin:/bin`,
  HOME: dir,
  TMPDIR: dir,
  ...more,
})
const ARGS = [SCRIPT, "pcb/main.circuit.tsx", "--preview"]
const look = () => {
  execFileSync(process.execPath, ARGS, { cwd: project, env: env() })
  return JSON.parse(
    fs.readFileSync(path.join(project, "pcb/build/main.preview.json"), "utf8")
  )[0]
}

describe.skipIf(process.platform === "win32")("board.mjs", () => {
  it("reads a board with Node.js alone, where there is no Bun, build after build", () => {
    expect(look()).toMatchObject({ by: "node" })
    // (again, by what was kept of where everything is)
    expect(look()).toMatchObject({ by: "node" })
  })

  it("runs tscircuit with Bun where there is one", () => {
    // (a stand-in, which reads a .tsx file by itself as Bun does)
    const loader = path.join(dir, "npx/node_modules/tsx/dist/loader.mjs")
    fs.writeFileSync(
      path.join(bin, "bun"),
      `#!/bin/sh\n[ "$1" = --version ] && exit 0\nBY=bun exec node --import "${loader}" "$@"\n`,
      { mode: 0o755 }
    )
    expect(look()).toMatchObject({ by: "bun" })
  })

  it("leaves the schematic out of a quick look", () => {
    expect(look()).toMatchObject({ schematicless: true })
  })

  it("ends what it is running when it is ended", async () => {
    const child = spawn(process.execPath, ARGS, {
      cwd: project,
      env: env({ HOLD: "1" }),
      stdio: "ignore",
    })
    const pid = path.join(dir, "pid")
    await expect.poll(() => fs.existsSync(pid), { timeout: 10_000 }).toBe(true)
    const running = Number(fs.readFileSync(pid, "utf8"))
    child.kill()
    await expect
      .poll(
        () => {
          try {
            process.kill(running, 0)
            return "running"
          } catch {
            return "ended"
          }
        },
        { timeout: 5_000 }
      )
      .toBe("ended")
  })
})
