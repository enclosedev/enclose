import * as THREE from "three"
import { describe, expect, it } from "vitest"

import { marksOf, named, paceOf, PACE, stagesOf } from "./following"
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

describe("named", () => {
  it("says one name, two, and then how many more", () => {
    expect(named(["Lid"])).toBe("Lid")
    expect(named(["Lid", "Hinge"])).toBe("Lid and Hinge")
    expect(named(["Lid", "Hinge", "Pin", "Base"])).toBe("Lid, Hinge and 2 more")
  })

  it("says a name once", () => {
    expect(named(["Screw", "Screw", "Lid"])).toBe("Screw and Lid")
  })
})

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
    expect(stagesOf(before, now, false)).toEqual([
      { kind: "new", parts: ["wheel"], says: "Adding wheel" },
      { kind: "new", parts: ["screw-1"], says: "Adding screw-1" },
      { kind: "new", parts: ["screw-2"], says: "Adding screw-2" },
    ])
  })

  it("shows the parts that are one piece together", () => {
    const now = model(
      part("board", "works", { piece: 1 }),
      part("chip", "works", { piece: 1 }),
      part("wheel", "works")
    )
    expect(stagesOf(new Map(), now, false).map((stage) => stage.says)).toEqual([
      "Adding board and chip",
      "Adding wheel",
    ])
  })

  it("says a first model is being made, and shows its shell last", () => {
    const now = model(
      part("shell", "case"),
      part("wheel", "works"),
      part("screw", "screws")
    )
    expect(stagesOf(new Map(), now, true).map((stage) => stage.says)).toEqual([
      "Making wheel",
      "Making screw",
      "Making shell",
    ])
  })

  it("puts the pieces of a group together where there are too many lots", () => {
    const parts = [
      ...Array.from({ length: 30 }, (_, n) => part(`wheel-${n}`, "works")),
      ...Array.from({ length: 4 }, (_, n) => part(`screw-${n}`, "screws")),
      part("shell", "case"),
    ]
    const stages = stagesOf(new Map(), model(...parts), false)
    expect(stages.length).toBeLessThanOrEqual(14)
    expect(stages.flatMap((stage) => stage.parts)).toHaveLength(35)
    expect(stages[0].says).toBe("Adding wheel-0, wheel-1 and 1 more")
    // a group with one lot to itself goes by its own name
    expect(stages.at(-2)?.says).toBe("Adding Screws")
    expect(stages.at(-1)?.says).toBe("Adding shell")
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
    const stages = stagesOf(new Map(), many, false)
    expect(stages.length).toBeLessThanOrEqual(14)
    expect(stages[0].says).toBe("Adding Group 0 and Group 1")
  })

  it("says how what was there is changed, after what is new", () => {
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
    expect(stagesOf(before, now, false)).toEqual([
      { kind: "new", parts: ["screw"], says: "Adding screw" },
      { kind: "changed", parts: ["shell"], says: "Reshaping shell" },
      { kind: "changed", parts: ["wheel"], says: "Moving wheel" },
      { kind: "changed", parts: ["dial"], says: "Recoloring dial" },
    ])
  })

  it("shows nothing of a model that is as it was", () => {
    const same = model(part("shell", "case"), part("wheel", "works"))
    expect(stagesOf(marksOf(same), same, false)).toEqual([])
  })
})
