// What a board costs to have made, reckoned when the window asks: by the app's
// kit/board-cost.mjs, which writes it beside what was built of the board, where it is
// read from with the rest of the board (see boards.ts). One reckoning of a board at a
// time: one asked for while another is going waits for it, and is then made, of the
// quantity asked last.
import { spawn } from "node:child_process"
import path from "node:path"

import { BOARD_FOLDER } from "../shared/board-format"

/** How long a reckoning is let take, ms: tscircuit may have to be fetched first. */
const COST_MS = 5 * 60_000

export type CostingDeps = {
  /** the app's script that reckons what a board costs */
  script: string
  /** runs it, in a project's folder: what it ended with, and what it said on stderr */
  run?: (
    script: string,
    args: string[],
    cwd: string
  ) => Promise<{ status: number | null; said: string }>
}

function runNode(
  script: string,
  args: string[],
  cwd: string
): Promise<{ status: number | null; said: string }> {
  return new Promise((resolve) => {
    let said = ""
    const child = spawn("node", [script, ...args], {
      cwd,
      stdio: ["ignore", "ignore", "pipe"],
    })
    const timer = setTimeout(() => child.kill(), COST_MS)
    child.stderr.on("data", (chunk) => {
      said = (said + String(chunk)).slice(-4000)
    })
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      resolve({
        status: null,
        said:
          error.code === "ENOENT"
            ? "Node.js is needed to reckon it, and there is none on this computer."
            : error.message,
      })
    })
    child.on("close", (status) => {
      clearTimeout(timer)
      resolve({ status, said })
    })
  })
}

export class Costing {
  private readonly deps: CostingDeps
  /** by project and board: what is being reckoned now */
  private going = new Map<string, Promise<string | null>>()

  constructor(deps: CostingDeps) {
    this.deps = deps
  }

  /**
   * Reckon what one of the boards in a project's folder, `root`, costs, as it was last
   * built: `quantity` of it, all assembled. Resolves to why it could not be, in a line,
   * or null where it was.
   */
  async cost(
    projectId: string,
    root: string,
    board: string,
    quantity: number
  ): Promise<string | null> {
    const key = `${projectId}:${board}`
    const before = this.going.get(key)
    if (before) await before.catch(() => null)
    const run = this.deps.run ?? runNode
    const now = run(
      this.deps.script,
      [
        path.join(BOARD_FOLDER, `${board}.circuit.tsx`),
        "--quantity",
        String(quantity),
      ],
      root
    ).then(({ status, said }) => {
      if (status === 0) return null
      const lines = said
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
      return lines[0] ?? "It could not be reckoned."
    })
    this.going.set(key, now)
    try {
      return await now
    } finally {
      if (this.going.get(key) === now) this.going.delete(key)
    }
  }
}
