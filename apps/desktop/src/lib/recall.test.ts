import { describe, expect, it } from "vitest"

import type { Said, ThreadItem } from "@shared/api"

import { saidIn, stepIn } from "./recall"

const said = (id: string, text: string, more: Partial<Said> = {}): Said => ({
  kind: "user",
  id,
  at: 0,
  text,
  part: null,
  ...more,
})
const answer: ThreadItem = {
  kind: "assistant",
  id: "answer",
  at: 0,
  text: "Done.",
  streaming: false,
}

describe("saidIn", () => {
  it("is what the user wrote, the oldest first and what waits last", () => {
    expect(
      saidIn(
        [said("a", "a box"), answer, said("b", "with a lid")],
        [said("c", "that screws on")]
      )
    ).toEqual([
      { id: "a", text: "a box" },
      { id: "b", text: "with a lid" },
      { id: "c", text: "that screws on" },
    ])
  })

  it("leaves out what the user did not write", () => {
    expect(
      saidIn([
        said("a", "look it over", { lookOver: true }),
        said("b", "make a guide", { assembly: true }),
        said("c", "summed up", { version: true }),
        said("d", "summed up", { madeFrom: "Arm" }),
        said("e", "handed over", { handedFrom: "Arm" }),
        said("f", "fit the board", { fitting: "Control board" }),
      ])
    ).toEqual([])
  })

  it("leaves out one with no words, and the marks of pictures that went with one", () => {
    const pictures = [{ id: "p", number: 1 }] as Said["pictures"]
    expect(
      saidIn([
        said("a", ""),
        said("b", "[Image 1]", { pictures }),
        said("c", "like [Image 1], but [Image 2]", { pictures }),
      ])
    ).toEqual([{ id: "c", text: "like, but [Image 2]" }])
  })

  it("has the same said twice running once", () => {
    expect(saidIn([said("a", "go on"), answer, said("b", "go on")])).toEqual([
      { id: "b", text: "go on" },
    ])
  })
})

describe("stepIn", () => {
  const all = saidIn([said("a", "one"), said("b", "two")])

  it("starts at the last, and goes back and forth", () => {
    expect(stepIn(all, null, -1)?.id).toBe("b")
    expect(stepIn(all, "b", -1)?.id).toBe("a")
    expect(stepIn(all, "a", 1)?.id).toBe("b")
  })

  it("has nothing past either end, or from one that is not there", () => {
    expect(stepIn(all, "a", -1)).toBeNull()
    expect(stepIn(all, "b", 1)).toBeNull()
    expect(stepIn(all, "gone", -1)).toBeNull()
    expect(stepIn([], null, -1)).toBeNull()
  })
})
