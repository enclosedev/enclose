// While an agent makes the first model a project has, there is none of it to show. So a
// box stands on the empty ground, the ghost of a thing, and every few seconds is another
// shape: something that is still being decided on. When the model comes, the box closes
// on where it stands, low, and then comes up to the height the model is; and the model
// is there under its lid, from the ground up, the way a thing is that is being printed:
// the shape it is, and only as much of it as has been laid down. Then the box goes out.
//
// Here is what shape the box is from one moment to the next, and how much of the model
// is there. It is drawn in the view (see ShapingBox, in shaping-box.tsx).
import * as THREE from "three"

/**
 * The shapes the box is by turns, mm: across, deep and tall. Each is unlike the one
 * before it in what it is most of, so that it is seen to change.
 */
export const SHAPES: readonly (readonly [number, number, number])[] = [
  [190, 122, 82],
  [88, 88, 158],
  [128, 128, 128],
  [200, 134, 56],
  [108, 164, 94],
]

/**
 * How long it keeps each shape, ms, and how long it takes to go to the next: it is
 * another shape every three and a half seconds, and is quick about becoming it, so
 * that for most of the time it stands as it is. It may be at this for minutes.
 */
export const TAKING = { kept: 2600, goes: 900 }
/** How sharply it sets off for the next shape: each tenth of the time halves what is left. */
const SNAP = 10

/** From none to all of the way, setting off gently and coming in gently. */
function eased(share: number): number {
  return THREE.MathUtils.smootherstep(share, 0, 1)
}

/**
 * From none to all of the way, setting off at once and coming in ever more gently: most
 * of the way is gone in the first of the time, and the rest of it is the settling.
 */
function snapped(share: number): number {
  const gone = THREE.MathUtils.clamp(share, 0, 1)
  return (1 - Math.pow(2, -SNAP * gone)) / (1 - Math.pow(2, -SNAP))
}

/** The shape the box is, this long after it was first there, ms. */
export function shapeAt(gone: number, into: THREE.Vector3): THREE.Vector3 {
  const each = TAKING.kept + TAKING.goes
  const since = Math.max(gone, 0)
  const turn = Math.floor(since / each)
  const from = SHAPES[turn % SHAPES.length]
  const to = SHAPES[(turn + 1) % SHAPES.length]
  const share = snapped((since - turn * each - TAKING.kept) / TAKING.goes)
  return into.set(
    THREE.MathUtils.lerp(from[0], to[0], share),
    THREE.MathUtils.lerp(from[1], to[1], share),
    THREE.MathUtils.lerp(from[2], to[2], share)
  )
}

/** The box of that shape, where it stands: on the ground, about the middle of it. */
export function standing(shape: THREE.Vector3, into: THREE.Box3): THREE.Box3 {
  into.min.set(-shape.x / 2, -shape.y / 2, 0)
  into.max.set(shape.x / 2, shape.y / 2, shape.z)
  return into
}

/**
 * How a model that has come is opened, ms: how long the box takes to close on it, how
 * long the box then takes to come up, with the model under it, and how long the box
 * takes to go out after that. And how much of its height there is of the model by the
 * time the box has closed on it, the first of it laid down; and how much room the box
 * leaves round it, as a share of how far across it is.
 */
export const OPENING = {
  closes: 600,
  rises: 1500,
  goes: 500,
  low: 0.05,
  room: 0.03,
}
/** How long after a model comes it is all there: its pieces are shown from then. */
export const OPENED = OPENING.closes + OPENING.rises
/** And how long after it comes there is no more of the box. */
export const OPENING_OVER = OPENED + OPENING.goes

/**
 * Where the opening is, this long after the model came, ms: how far the box has closed
 * on it, how much of the model's height is there, from the ground up, and how much is
 * left of the box. It comes up at much the same rate all the way, as what is printed
 * does, but for setting off and coming in gently.
 */
export function openingAt(gone: number): {
  closed: number
  risen: number
  left: number
} {
  const closed = eased(gone / OPENING.closes)
  const share = THREE.MathUtils.clamp(
    (gone - OPENING.closes) / OPENING.rises,
    0,
    1
  )
  const up = (share + THREE.MathUtils.smoothstep(share, 0, 1)) / 2
  return {
    closed,
    risen: THREE.MathUtils.lerp(OPENING.low * closed, 1, up),
    left: 1 - THREE.MathUtils.smoothstep((gone - OPENED) / OPENING.goes, 0, 1),
  }
}

/**
 * The box at that point of the opening: on its way from the shape it had (`from`) to
 * the box a model fills (`model`), as much of that as is there, with room round it.
 */
export function closing(
  { closed, risen }: { closed: number; risen: number },
  from: THREE.Box3,
  model: THREE.Box3,
  into: THREE.Box3
): THREE.Box3 {
  const { min, max } = model
  const room =
    Math.max(max.x - min.x, max.y - min.y, max.z - min.z) * OPENING.room
  into.min.set(min.x - room, min.y - room, min.z)
  into.max.set(
    max.x + room,
    max.y + room,
    min.z + (max.z - min.z) * risen + room
  )
  into.min.lerpVectors(from.min, into.min, closed)
  into.max.lerpVectors(from.max, into.max, closed)
  return into
}
