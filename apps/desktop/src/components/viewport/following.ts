// What an agent has just made does not all come at once: it is put in the view piece by
// piece, in the order the model has them. The model is built already by then: what is
// staged is only how it is shown, and the app works that out from the model itself.
//
// Here is what of a model is new or changed since it was last looked at, the lots that
// is shown in, how long each has, and which has been got to. It is drawn in the view
// (see Arrival and Sketch in scene.tsx).
import * as React from "react"
import * as THREE from "three"

import type { LoadedModel, LoadedPart } from "./load"

/**
 * A lot of parts that is shown together. New: the model had none of them, and they are
 * shown coming. Changed: it had them, and they are another shape now, somewhere else, or
 * another colour; they are picked out for a moment, and no more.
 */
export type Stage = { kind: "new" | "changed"; parts: string[] }

/** The most lots there are of each kind: more than that is too long to sit through. */
const MOST = { new: 14, changed: 3 }
/**
 * How long a lot has, ms, where there are few of them: long enough for the light to be
 * seen going across it. The least it has, where there are many; and how long all of
 * them have between them, which is what makes it less.
 */
export const PACE = { each: 1500, least: 1000, all: 15000 }

/** How long each of this many lots has, ms. */
export function paceOf(lots: number): number {
  if (lots <= 0) return PACE.each
  return THREE.MathUtils.clamp(PACE.all / lots, PACE.least, PACE.each)
}

const rounded = (n: number) => Math.round(n * 100) / 100

/**
 * What a part is, in three marks: its shape, where it stands and its colour. Two parts
 * of one name with the same marks are the same part, as far as anyone looking can tell.
 */
export function markOf(part: LoadedPart): {
  shape: string
  place: string
  colour: string
} {
  const { min, max } = part.box
  return {
    shape: [
      part.faces,
      part.edges.length,
      ...[min.x, min.y, min.z, max.x, max.y, max.z].map(rounded),
    ].join(","),
    place: part.home.elements.map(rounded).join(","),
    colour: part.part.color ?? "",
  }
}

export type Marks = ReadonlyMap<string, ReturnType<typeof markOf>>

/** Every part of a model by what it is: what the next one is told from. */
export function marksOf(loaded: LoadedModel): Marks {
  return new Map(loaded.parts.map((part) => [part.part.id, markOf(part)]))
}

/** Parts that are shown together. */
type Lot = LoadedPart[]

/** Lots made fewer: no more than `most` of them, neighbours going together. */
function fewer(lots: Lot[], most: number): Lot[] {
  if (lots.length <= most) return lots
  const each = Math.ceil(lots.length / most)
  const out: Lot[] = []
  for (let from = 0; from < lots.length; from += each)
    out.push(lots.slice(from, from + each).flat())
  return out
}

/**
 * Parts in the lots they are shown in: piece by piece, a piece being the parts that are
 * one object (see apart.ts), in the order the model has its groups, which is the order
 * whoever wrote it made them in. The groups that are the thing's shell come after the
 * rest: what is inside is seen coming before it is closed in.
 *
 * No more than `most` lots. Past that the pieces of a group go together, a few at a
 * time, each group having its share of the lots by how many pieces it is.
 */
function lotsOf(
  parts: LoadedPart[],
  groups: LoadedModel["model"]["groups"],
  most: number
): Lot[] {
  const turn = (id: string) => {
    const at = groups.findIndex((group) => group.id === id)
    if (at < 0) return groups.length
    return groups[at].shell ? groups.length + 1 + at : at
  }
  // each group's pieces, in the order the model has them
  const byGroup = new Map<string, Map<number, LoadedPart[]>>()
  for (const part of parts) {
    const pieces = byGroup.get(part.part.group) ?? new Map()
    byGroup.set(part.part.group, pieces)
    pieces.set(part.piece, [...(pieces.get(part.piece) ?? []), part])
  }
  const each = [...byGroup]
    .sort(([a], [b]) => turn(a) - turn(b))
    .map(([, pieces]): Lot[] => [...pieces.values()])
  const all = each.reduce((sum, pieces) => sum + pieces.length, 0)
  if (all <= most) return each.flat()
  // more groups than lots: each is one, and neighbours go together
  if (each.length >= most)
    return fewer(
      each.map((pieces) => pieces.flat()),
      most
    )
  // a share of the lots to each group, and one at the least: what that gives too many
  // of is taken from whichever has the most
  const shares = each.map((pieces) =>
    Math.max(1, Math.floor((most * pieces.length) / all))
  )
  for (let over = shares.reduce((a, b) => a + b, 0) - most; over > 0; over--)
    shares[shares.indexOf(Math.max(...shares))]--
  return each.flatMap((pieces, index) => fewer(pieces, shares[index]))
}

/**
 * What of a model is shown, and in what order, once an agent has made it: the parts it
 * had none of before, a lot at a time; and then the ones it had that are not what they
 * were.
 */
export function stagesOf(before: Marks, loaded: LoadedModel): Stage[] {
  const { groups } = loaded.model
  const fresh = loaded.parts.filter((part) => !before.has(part.part.id))
  const stages: Stage[] = lotsOf(fresh, groups, MOST.new).map((lot) => ({
    kind: "new",
    parts: lot.map((part) => part.part.id),
  }))
  // what is changed, by how: a part that is another shape may well stand elsewhere too,
  // and it is with the others that are another shape that it is shown
  const changed = new Map<string, LoadedPart[]>()
  for (const part of loaded.parts) {
    const was = before.get(part.part.id)
    if (!was) continue
    const now = markOf(part)
    const how =
      now.shape !== was.shape
        ? "shape"
        : now.place !== was.place
          ? "place"
          : now.colour !== was.colour
            ? "colour"
            : null
    if (how) changed.set(how, [...(changed.get(how) ?? []), part])
  }
  // (those that are another shape first, whichever the model has first)
  const each = Math.max(1, Math.floor(MOST.changed / Math.max(changed.size, 1)))
  for (const how of ["shape", "place", "colour"])
    for (const lot of lotsOf(changed.get(how) ?? [], groups, each))
      stages.push({ kind: "changed", parts: lot.map((part) => part.part.id) })
  return stages
}

/** What is shown of what an agent has made, a lot at a time: each with the box it fills. */
export type Staged = {
  stages: (Stage & { box: THREE.Box3 })[]
  /** the box all of them fill between them */
  box: THREE.Box3
  /** it is the first model the project has */
  first: boolean
  /** when it came, ms: another for each that comes */
  at: number
}

/**
 * Which lot has been got to, of what is being shown: from the first, on by one as each
 * has had its time, to one past the last, when it is over. `still` is for whoever has
 * asked for less to move: it is over from the first.
 */
export function useStep(staged: Staged | null, still: boolean): number {
  const lots = staged?.stages.length ?? 0
  const [got, setGot] = React.useState({ at: staged?.at ?? null, step: 0 })
  const at = staged?.at ?? null
  // (another has come: it begins again, from the first of its own)
  if (got.at !== at) setGot({ at, step: 0 })
  const step = got.at === at ? got.step : 0
  const under = !still && staged !== null && step < lots
  React.useEffect(() => {
    if (!under) return
    const next = setTimeout(
      () => setGot((was) => (was.at === at ? { at, step: was.step + 1 } : was)),
      paceOf(lots)
    )
    return () => clearTimeout(next)
  }, [under, at, step, lots])
  return still ? lots : step
}
