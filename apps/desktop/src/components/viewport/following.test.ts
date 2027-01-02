import * as THREE from "three"
import { describe, expect, it } from "vitest"

import { marksOf, paceOf, PACE, stagesOf } from "./following"
import type { LoadedModel, LoadedPart } from "./load"

const GROUPS = [
  { id: "case", label: "Case", shell: true },
  { id: "works", label: "Works", shell: false },
  { id: "screws", label: "Screws", shell: false },
]

/** (each a piece of its own, unless it is said which piece it is of) */
let pieces = 0

function part(
  id: string,
  group: string,
  how: { size?: number; at?: number; color?: string; piece?: number } = {}
): LoadedPart {
  const size = how.size ?? 10
  return {
    part: { id, label: id, group, color: how.color ?? null },
    piece: how.piece ?? 1000 + pieces++,
    faces: 6,
    edges: new Float32Array(72),
    box: new THREE.Box3(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(size, size, size)
    ),
    home: new THREE.Matrix4().makeTranslation(how.at ?? 0, 0, 0),
  } as unknown as LoadedPart
}

const model = (...parts: LoadedPart[]) =>
  ({ model: { groups: GROUPS }, parts }) as unknown as LoadedModel

describe("paceOf", () => {
  it("gives a few lots their time, and many of them less", () => {
    expect(paceOf(2)).toBe(PACE.each)
    expect(paceOf(12)).toBeLessThan(PACE.each)
    expect(paceOf(100)).toBe(PACE.least)
  })
})

describe("stagesOf", () => {
  it("shows what is new piece by piece, in the order of the model's groups", () => {
    const before = marksOf(model(part("shell", "case")))
    const now = model(
      part("shell", "case"),
      part("screw-1", "screws"),
      part("wheel", "works"),
      part("screw-2", "screws")
    )
    expect(stagesOf(before, now)).toEqual([
      { kind: "new", parts: ["wheel"] },
      { kind: "new", parts: ["screw-1"] },
      { kind: "new", parts: ["screw-2"] },
    ])
  })

  it("shows the parts that are one piece together", () => {
    const now = model(
      part("board", "works", { piece: 1 }),
      part("chip", "works", { piece: 1 }),
      part("wheel", "works")
    )
    expect(stagesOf(new Map(), now).map((stage) => stage.parts)).toEqual([
      ["board", "chip"],
      ["wheel"],
    ])
  })

  it("shows a model's shell last", () => {
    const now = model(
      part("shell", "case"),
      part("wheel", "works"),
      part("screw", "screws")
    )
    expect(stagesOf(new Map(), now).map((stage) => stage.parts)).toEqual([
      ["wheel"],
      ["screw"],
      ["shell"],
    ])
  })

  it("puts the pieces of a group together where there are too many lots", () => {
    const parts = [
      ...Array.from({ length: 30 }, (_, n) => part(`wheel-${n}`, "works")),
      ...Array.from({ length: 4 }, (_, n) => part(`screw-${n}`, "screws")),
      part("shell", "case"),
    ]
    const stages = stagesOf(new Map(), model(...parts))
    expect(stages.length).toBeLessThanOrEqual(14)
    expect(stages.flatMap((stage) => stage.parts)).toHaveLength(35)
    expect(stages[0].parts).toEqual(["wheel-0", "wheel-1", "wheel-2"])
    // a group with one lot to itself is all in it
    expect(stages.at(-2)?.parts).toEqual([
      "screw-0",
      "screw-1",
      "screw-2",
      "screw-3",
    ])
    expect(stages.at(-1)?.parts).toEqual(["shell"])
  })

  it("shows a group as one lot where there are more groups than lots", () => {
    const groups = Array.from({ length: 20 }, (_, n) => ({
      id: `g${n}`,
      label: `Group ${n}`,
      shell: false,
    }))
    const parts = groups.flatMap((group) => [
      part(`${group.id}-a`, group.id),
      part(`${group.id}-b`, group.id),
    ])
    const many = { model: { groups }, parts } as unknown as LoadedModel
    const stages = stagesOf(new Map(), many)
    expect(stages.length).toBeLessThanOrEqual(14)
    expect(stages[0].parts).toEqual(["g0-a", "g0-b", "g1-a", "g1-b"])
  })

  it("shows what was there and is changed, after what is new", () => {
    const before = marksOf(
      model(
        part("shell", "case"),
        part("wheel", "works"),
        part("dial", "works")
      )
    )
    const now = model(
      part("shell", "case", { size: 12 }),
      part("wheel", "works", { at: 5 }),
      part("dial", "works", { color: "#ffffff" }),
      part("screw", "screws")
    )
    expect(stagesOf(before, now)).toEqual([
      { kind: "new", parts: ["screw"] },
      { kind: "changed", parts: ["shell"] },
      { kind: "changed", parts: ["wheel"] },
      { kind: "changed", parts: ["dial"] },
    ])
  })

  it("shows nothing of a model that is as it was", () => {
    const same = model(part("shell", "case"), part("wheel", "works"))
    expect(stagesOf(marksOf(same), same)).toEqual([])
  })
})
