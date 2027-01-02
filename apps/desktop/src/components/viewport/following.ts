// An agent at work, followed. What it has just made does not all come at once: it is put
// in the view piece by piece, in the order the model has them, and a pointer of the
// agent's own goes across each as it comes and says what it is. The model is built already by
// then: what is staged is only how it is shown, and the app works that out from the model
// itself.
//
// Here is what of a model is new or changed since it was last looked at, the lots that
// is shown in, what is said of each, and how long each has. It is drawn in the view (see
// follow.tsx, and Arrival in scene.tsx).
import * as THREE from "three"

import type { LoadedModel, LoadedPart } from "./load"

/**
 * A lot of parts that is shown together. New: the model had none of them, and they are
 * shown coming. Changed: it had them, and they are another shape now, somewhere else, or
 * another colour; they are pointed at, and no more.
 */
export type Stage = { kind: "new" | "changed"; parts: string[]; says: string }

/** The most lots there are of each kind: more than that is too long to sit through. */
const MOST = { new: 14, changed: 3 }
/**
 * How long a lot has, ms, where there are few of them: long enough for the pointer to
 * be seen going across it. The least it has, where there are many; and how long all of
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

/** Names in a line: "Lid", "Lid and Hinge", "Lid, Hinge and 3 more". */
export function named(names: string[]): string {
  const each = [...new Set(names)]
  if (each.length <= 2) return each.join(" and ")
  return `${each[0]}, ${each[1]} and ${each.length - 2} more`
}

type Lot = { name: string; parts: LoadedPart[] }

/** So many lots in a row as one, which goes by their names. */
const together = (lots: Lot[]): Lot => ({
  name: named(lots.map((lot) => lot.name)),
  parts: lots.flatMap((lot) => lot.parts),
})

/** Lots made fewer: no more than `most` of them, neighbours going together. */
function fewer(lots: Lot[], most: number): Lot[] {
  if (lots.length <= most) return lots
  const each = Math.ceil(lots.length / most)
  const out: Lot[] = []
  for (let from = 0; from < lots.length; from += each)
    out.push(together(lots.slice(from, from + each)))
  return out
}

/**
 * Parts in the lots they are shown in: piece by piece, a piece being the parts that are
 * one object (see apart.ts), in the order the model has its groups, which is the order
 * whoever wrote it made them in. The groups that are the thing's shell come after the
 * rest: what is inside is seen coming before it is closed in.
 *
 * No more than `most` lots. Past that the pieces of a group go together, a few at a
 * time, each group having its share of the lots by how many pieces it is; a group that
 * has one lot to itself goes by its own name.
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
    .map(([id, pieces]) => ({
      name: groups.find((group) => group.id === id)?.label ?? id,
      pieces: [...pieces.values()].map((made): Lot => ({
        name: named(made.map((part) => part.part.label)),
        parts: made,
      })),
    }))
  const all = each.reduce((sum, group) => sum + group.pieces.length, 0)
  if (all <= most) return each.flatMap((group) => group.pieces)
  // more groups than lots: each is one, and neighbours go together
  const whole = (group: (typeof each)[number]): Lot => ({
    name: group.name,
    parts: group.pieces.flatMap((piece) => piece.parts),
  })
  if (each.length >= most) return fewer(each.map(whole), most)
  // a share of the lots to each group, and one at the least: what that gives too many
  // of is taken from whichever has the most
  const shares = each.map((group) =>
    Math.max(1, Math.floor((most * group.pieces.length) / all))
  )
  for (let over = shares.reduce((a, b) => a + b, 0) - most; over > 0; over--)
    shares[shares.indexOf(Math.max(...shares))]--
  return each.flatMap((group, index) =>
    shares[index] === 1 && group.pieces.length > 1
      ? [whole(group)]
      : fewer(group.pieces, shares[index])
  )
}

/** What is said of a lot: what is being done, and to what. */
const said = (verb: string, lot: Lot) => `${verb} ${lot.name}`

/**
 * What of a model is shown, and in what order, to whoever is following the agent that
 * made it: the parts it had none of before, a lot at a time; and then the ones it had
 * that are not what they were. `first` is for a model that is the first its project has,
 * every part of it new: it is being made, not added to.
 */
export function stagesOf(
  before: Marks,
  loaded: LoadedModel,
  first: boolean
): Stage[] {
  const { groups } = loaded.model
  const fresh = loaded.parts.filter((part) => !before.has(part.part.id))
  const stages: Stage[] = lotsOf(fresh, groups, MOST.new).map((lot) => ({
    kind: "new",
    parts: lot.parts.map((part) => part.part.id),
    says: said(first ? "Making" : "Adding", lot),
  }))
  // what is changed, by how: a part that is another shape may well stand elsewhere too,
  // and it is the shape that is said of it
  const changed = new Map<string, LoadedPart[]>()
  for (const part of loaded.parts) {
    const was = before.get(part.part.id)
    if (!was) continue
    const now = markOf(part)
    const verb =
      now.shape !== was.shape
        ? "Reshaping"
        : now.place !== was.place
          ? "Moving"
          : now.colour !== was.colour
            ? "Recoloring"
            : null
    if (verb) changed.set(verb, [...(changed.get(verb) ?? []), part])
  }
  const each = Math.max(1, Math.floor(MOST.changed / Math.max(changed.size, 1)))
  for (const [verb, parts] of changed)
    for (const lot of lotsOf(parts, groups, each))
      stages.push({
        kind: "changed",
        parts: lot.parts.map((part) => part.part.id),
        says: said(verb, lot),
      })
  return stages
}
