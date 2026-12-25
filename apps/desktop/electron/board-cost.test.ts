import { describe, expect, it } from "vitest"

import { Costing } from "./board-cost"

describe("Costing", () => {
  it("runs the kit's script on the board, of the quantity asked", async () => {
    const ran: { args: string[]; cwd: string }[] = []
    const costing = new Costing({
      script: "/kit/board-cost.mjs",
      run: async (_, args, cwd) => {
        ran.push({ args, cwd })
        return { status: 0, said: "" }
      },
    })
    expect(await costing.cost("p", "/project", "main", 25)).toBeNull()
    expect(ran).toEqual([
      {
        args: ["pcb/main.circuit.tsx", "--quantity", "25"],
        cwd: "/project",
      },
    ])
  })

  it("says why it could not be, in the script's first line", async () => {
    const costing = new Costing({
      script: "/kit/board-cost.mjs",
      run: async () => ({
        status: 1,
        said: "\nmain has not been built yet.\nmore\n",
      }),
    })
    expect(await costing.cost("p", "/project", "main", 5)).toBe(
      "main has not been built yet."
    )
  })

  it("reckons one board once at a time, the later after the earlier", async () => {
    const order: string[] = []
    let let_go = () => {}
    const costing = new Costing({
      script: "/kit/board-cost.mjs",
      run: (_, args) => {
        order.push(`start ${args[2]}`)
        return new Promise((resolve) => {
          const done = () => {
            order.push(`end ${args[2]}`)
            resolve({ status: 0, said: "" })
          }
          if (args[2] === "5") let_go = done
          else done()
        })
      },
    })
    const first = costing.cost("p", "/project", "main", 5)
    const second = costing.cost("p", "/project", "main", 10)
    await Promise.resolve()
    expect(order).toEqual(["start 5"])
    let_go()
    await Promise.all([first, second])
    expect(order).toEqual(["start 5", "end 5", "start 10", "end 10"])
  })
})
