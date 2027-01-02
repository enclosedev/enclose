import { describe, expect, it } from "vitest"

import { alsoWorkingOn, stillWorkingOn, workingOnSaid } from "./working-on"

const parts = [
  { id: "case", label: "Case" },
  { id: "lid", label: "Lid" },
  { id: "hinge", label: "Hinge" },
]

describe("what an agent says it is at work on", () => {
  it("sets those parts apart from the rest of the model", () => {
    const said = workingOnSaid(parts, ["lid", "hinge", "lid"], 100)
    expect(said).toEqual({
      ok: true,
      working: { ids: ["lid", "hinge"], rest: ["case"], at: 100 },
      answer: { inColour: ["Lid", "Hinge"], outlined: 1 },
    })
  })

  it("is told which ids there are, when it gives one no part has", () => {
    const said = workingOnSaid(parts, ["lid", "cover"], 100)
    expect(said.ok).toBe(false)
    if (said.ok) return
    expect(said.error).toContain('"cover"')
    expect(said.error).toContain("case, lid, hinge")
  })

  it("sets nothing apart for no parts, or for all of them", () => {
    expect(workingOnSaid(parts, [], 100)).toMatchObject({
      ok: true,
      working: null,
    })
    expect(workingOnSaid(parts, ["case", "lid", "hinge"], 100)).toMatchObject({
      ok: true,
      working: null,
    })
  })

  it("holds for as long as the turn it was said in lasts", () => {
    const working = { ids: ["lid"], rest: ["case"], at: 100 }
    expect(stillWorkingOn(working, [{ status: "working", since: 50 }])).toBe(
      true
    )
    expect(stillWorkingOn(working, [{ status: "asking", since: 50 }])).toBe(
      true
    )
    // that turn is over
    expect(stillWorkingOn(working, [{ status: "idle", since: null }])).toBe(
      false
    )
    // and this is another, begun since
    expect(stillWorkingOn(working, [{ status: "working", since: 200 }])).toBe(
      false
    )
    expect(stillWorkingOn(undefined, [{ status: "working", since: 50 }])).toBe(
      false
    )
  })

  it("takes a part the agent has changed since to be one it is at", () => {
    const working = { ids: ["lid"], rest: ["case", "hinge"], at: 100 }
    expect(alsoWorkingOn(working, ["hinge", "foot"])).toEqual({
      ids: ["lid", "hinge"],
      rest: ["case"],
      at: 100,
    })
    expect(alsoWorkingOn(working, ["lid"])).toBe(working)
  })
})
