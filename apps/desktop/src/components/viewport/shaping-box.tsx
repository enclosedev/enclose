// The box that stands on the empty ground while an agent makes the first model a project
// has, and that the model is then laid down in, from the ground up: drawn by its edges, in the colour the agent's
// pointer is, with the ones behind it broken and faint, and the ground it stands on
// tinted. What shape it is, and how the model is opened in it, is worked out in
// shaping.ts.
import * as React from "react"
import * as THREE from "three"
import { useFrame, useThree } from "@react-three/fiber"
import { LineMaterial } from "three/addons/lines/LineMaterial.js"
import { LineSegments2 } from "three/addons/lines/LineSegments2.js"
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js"

import { bridge } from "./bridge"
import {
  closing,
  OPENED,
  OPENING_OVER,
  openingAt,
  shapeAt,
  SHAPES,
  standing,
} from "./shaping"

/**
 * How its edges are drawn: how wide, in pixels, and how strongly, the ones in front and
 * the ones behind the rest of it. Those are broken, into this many strokes for as far
 * as the box is across at its most. And how strongly the ground under it is tinted.
 */
const DRAWN = { width: 1.25, front: 0.9, behind: 0.4, strokes: 30, ground: 0.1 }

const NOT_PICKED = () => {}
/** As far from the plane a sketch is laid down to as leaves all of it there. */
const ALL_THERE = 1e6
/** It is for whoever is at the view, not for a picture of it. */
const PASSING = { passing: true }
/** The ground under a box that is one each way, and stands at none. */
const UNDER = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0)

/**
 * The twelve edges of a box that is one each way, from none, in two lots: the three
 * that meet at its corner furthest from the eye, which are behind the rest, one along
 * each axis in turn; and the nine others. `far` says which corner that is: a bit for
 * each axis, set where it is the far end of it.
 */
function edgesOf(far: number): { front: number[]; behind: number[] } {
  const front: number[] = []
  const behind: number[] = []
  for (let along = 0; along < 3; along++) {
    const b = (along + 1) % 3
    const c = (along + 2) % 3
    for (let u = 0; u < 2; u++)
      for (let v = 0; v < 2; v++) {
        const from = [0, 0, 0]
        from[b] = u
        from[c] = v
        const to = [...from]
        to[along] = 1
        const hid = u === ((far >> b) & 1) && v === ((far >> c) & 1)
        ;(hid ? behind : front).push(...from, ...to)
      }
  }
  return { front, behind }
}

/**
 * All that it is drawn with: its edges in front and behind, and the ground under it.
 * And what is kept of it from one drawing to the next: the box it is, and which of its
 * corners was last the far one.
 */
function make(order: number) {
  const line = (dashed: boolean) =>
    new LineMaterial({
      linewidth: DRAWN.width,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      dashed,
    })
  // how far along itself each of the three behind goes, mm: what their strokes go by
  const lengths = new THREE.InstancedInterleavedBuffer(
    new Float32Array(6),
    2,
    1
  )
  lengths.setUsage(THREE.DynamicDrawUsage)
  // one lot of edges for each corner that can be the far one, made as it first is
  const lots = new Map<
    number,
    { front: LineSegmentsGeometry; behind: LineSegmentsGeometry }
  >()
  const lot = (far: number) => {
    let found = lots.get(far)
    if (!found) {
      const edges = edgesOf(far)
      found = {
        front: new LineSegmentsGeometry().setPositions(edges.front),
        behind: new LineSegmentsGeometry().setPositions(edges.behind),
      }
      found.behind.setAttribute(
        "instanceDistanceStart",
        new THREE.InterleavedBufferAttribute(lengths, 1, 0)
      )
      found.behind.setAttribute(
        "instanceDistanceEnd",
        new THREE.InterleavedBufferAttribute(lengths, 1, 1)
      )
      lots.set(far, found)
    }
    return found
  }
  const first = lot(0)
  const front = new LineSegments2(first.front, line(false))
  const behind = new LineSegments2(first.behind, line(true))
  const ground = new THREE.Mesh(
    UNDER,
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    })
  )
  for (const object of [ground, behind, front]) {
    object.raycast = NOT_PICKED
    object.frustumCulled = false
    object.renderOrder = order
  }
  return {
    front,
    behind,
    ground,
    lengths,
    lot,
    far: 0,
    box: standing(new THREE.Vector3(...SHAPES[0]), new THREE.Box3()),
    shape: new THREE.Vector3(),
    size: new THREE.Vector3(),
    middle: new THREE.Vector3(),
    held: new THREE.Vector3(),
    eye: new THREE.Vector3(),
    level: new THREE.Vector3(),
    down: new THREE.Vector3(),
    seen: new THREE.Matrix4(),
    dispose() {
      for (const one of lots.values()) {
        one.front.dispose()
        one.behind.dispose()
      }
      front.material.dispose()
      behind.material.dispose()
      ground.material.dispose()
    },
  }
}

/**
 * The box: as `model` is null, on the ground and changing shape, for as long as a first
 * model is being made; and once there is the box that model fills, closing on it and
 * coming up, and then gone. As it comes up the model is there under its lid, the shape
 * it is, and none of it above: `laid` is the plane that is up to, which the sketch of
 * the model is drawn as far as. `onOpened` is called when all of the model is there.
 *
 * The agent's pointer has hold of a corner of it until then (see `bridge.held`).
 */
export function ShapingBox({
  model,
  colour,
  order,
  laid,
  onOpened,
}: {
  model: THREE.Box3 | null
  colour: THREE.Color
  /** where among all that is drawn its lines go */
  order: number
  laid: THREE.Plane
  onOpened: () => void
}) {
  const invalidate = useThree((state) => state.invalidate)
  // For whoever has asked for less to move it is there, and stays the shape it is.
  const still = React.useMemo(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    []
  )
  const frame = React.useRef<THREE.Group>(null)
  const drawn = React.useRef<ReturnType<typeof make> | null>(null)
  React.useEffect(() => {
    const group = frame.current
    if (!group) return
    const made = make(order)
    group.add(made.ground, made.behind, made.front)
    drawn.current = made
    invalidate()
    return () => {
      group.remove(made.ground, made.behind, made.front)
      made.dispose()
      drawn.current = null
    }
  }, [order, invalidate])
  React.useEffect(() => {
    const made = drawn.current
    if (!made) return
    made.front.material.color.copy(colour)
    made.behind.material.color.copy(colour)
    made.ground.material.color.copy(colour)
    invalidate()
  }, [colour, order, invalidate])

  // All of every sketch is there again, whenever the box is not there to lay one down.
  React.useEffect(
    () => () => {
      bridge.held = null
      laid.setComponents(0, 1, 0, ALL_THERE)
      invalidate()
    },
    [laid, invalidate]
  )

  const began = React.useRef<number | null>(null)
  // the model that has come: when it was first drawn, the shape the box was then, and
  // whether it has been said that it is all the way up
  const came = React.useRef<{
    at: number
    from: THREE.Box3
    told: boolean
  } | null>(null)

  useFrame(({ camera }) => {
    const group = frame.current
    const made = drawn.current
    if (!group?.parent || !made) return
    const at = performance.now()
    began.current ??= at
    const { box, size, middle } = made
    let left = 1
    let moving = !still
    let there = 1
    if (!model) {
      came.current = null
      if (!still) standing(shapeAt(at - began.current, made.shape), box)
    } else {
      // (the frame a model is first drawn in can be long in coming: it opens from then)
      came.current ??= { at, from: box.clone(), told: false }
      const gone = at - came.current.at
      const opening = openingAt(gone)
      closing(opening, came.current.from, model, box)
      left = opening.left
      there = opening.risen
      if (gone >= OPENED && !came.current.told) {
        came.current.told = true
        onOpened()
      }
      moving = gone < OPENING_OVER
    }
    // the corner the agent's pointer has hold of, until the model is up
    bridge.held = came.current?.told
      ? null
      : made.held.set(box.max.x, box.min.y, box.max.z)

    box.getSize(size)
    box.getCenter(middle)
    group.position.copy(box.min)
    group.scale.set(
      Math.max(size.x, 1e-3),
      Math.max(size.y, 1e-3),
      Math.max(size.z, 1e-3)
    )
    group.visible = left > 0

    // How far up the model has been laid down, in the view's own frame: under that the
    // sketch of it is there, and over it is not yet.
    if (model && there < 1) {
      made.level
        .set(0, 0, THREE.MathUtils.lerp(model.min.z, model.max.z, there))
        .applyMatrix4(group.parent.matrixWorld)
      made.down.set(0, 0, -1).transformDirection(group.parent.matrixWorld)
      laid.setFromNormalAndCoplanarPoint(made.down, made.level)
    } else laid.setComponents(0, 1, 0, ALL_THERE)

    // Which corner of it is furthest from the eye: the three edges that meet there are
    // the ones behind the rest. With no lens that goes by which way the eye looks.
    made.seen.copy(group.parent.matrixWorld).invert()
    const { eye } = made
    const flat = (camera as THREE.OrthographicCamera).isOrthographicCamera
    if (flat) camera.getWorldDirection(eye).transformDirection(made.seen)
    else eye.copy(camera.position).applyMatrix4(made.seen).sub(middle).negate()
    const far = (eye.x > 0 ? 1 : 0) | (eye.y > 0 ? 2 : 0) | (eye.z > 0 ? 4 : 0)
    if (far !== made.far) {
      made.far = far
      const lot = made.lot(far)
      made.front.geometry = lot.front
      made.behind.geometry = lot.behind
    }
    const lengths = made.lengths.array as Float32Array
    lengths[1] = size.x
    lengths[3] = size.y
    lengths[5] = size.z
    made.lengths.needsUpdate = true
    const stroke = Math.max(size.x, size.y, size.z) / DRAWN.strokes
    made.behind.material.dashSize = stroke
    made.behind.material.gapSize = stroke * 0.8

    made.front.material.opacity = DRAWN.front * left
    made.behind.material.opacity = DRAWN.behind * left
    made.ground.material.opacity = DRAWN.ground * left
    if (moving) invalidate()
  })

  return <group ref={frame} userData={PASSING} />
}
