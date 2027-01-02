// The box that stands on the empty ground while an agent makes the first model a project
// has, and that the model is then laid down in, from the ground up. It is the ghost of a
// thing: its sides the least tint, seen through, and its edges drawn, the ones behind
// it broken and faint. A light goes across its sides one way, over and over, and across
// its edges the other, the two passing in the middle of it. What shape it is, and how
// the model is opened in it, is worked out in shaping.ts.
import * as React from "react"
import * as THREE from "three"
import { useFrame, useThree } from "@react-three/fiber"
import { LineMaterial } from "three/addons/lines/LineMaterial.js"
import { LineSegments2 } from "three/addons/lines/LineSegments2.js"
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js"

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
 * the ones behind the rest of it. Those are dots, a pixel wide: how long each is, and
 * how far it is to the next, in pixels, however near the box is seen from.
 */
const DRAWN = {
  width: 1.25,
  front: 0.9,
  fine: 1,
  behind: 0.4,
  dot: 1.5,
  gap: 4.5,
}
/**
 * The light that goes across it. How strongly a side is tinted out of the light, and
 * how much more in it; and how much of an edge's own strength it has out of it. How
 * long the light takes to come round again, in seconds; how far one is from the next,
 * in boxes, so that for some of that time there is none on it; and how narrow it is.
 * It goes across the view, left to right over the sides and right to left along the
 * edges, and leans by this much of upwards as it does.
 */
const LIGHT = {
  side: 0.035,
  lit: 0.1,
  edge: 0.3,
  every: 3.6,
  apart: 1.8,
  narrow: 3,
  lean: 0.4,
}

const NOT_PICKED = () => {}
/** As far from the plane a sketch is laid down to as leaves all of it there. */
const ALL_THERE = 1e6
/** It is for whoever is at the view, not for a picture of it. */
const PASSING = { passing: true }
/** The sides of a box that is one each way, from none. */
const SIDES = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5)

/**
 * How much of the light there is at a place in the box, from none to 1: `way` is which
 * way it is going across, 1 or -1. `lightAcross` and `lightNow` say where across the
 * box, as it is seen, a place is, from 0 at one side to 1 at the other; and how far
 * round the light has come.
 */
const LIT = /* glsl */ `
  uniform vec3 lightAcross;
  uniform vec2 lightNow;
  float lit(vec3 at, float way) {
    float across = dot(at, lightAcross) + lightNow.x - 0.5;
    float round = across / ${LIGHT.apart.toFixed(3)} + way * lightNow.y;
    return pow(0.5 + 0.5 * cos(6.2831853 * round), ${LIGHT.narrow.toFixed(1)});
  }
`

type Light = {
  lightAcross: { value: THREE.Vector3 }
  lightNow: { value: THREE.Vector2 }
}

/** An edge that is less strongly drawn out of the light, which goes along it. */
const edgeInTheLight =
  (light: Light) =>
  (shader: {
    uniforms: Record<string, unknown>
    vertexShader: string
    fragmentShader: string
  }) => {
    Object.assign(shader.uniforms, light)
    shader.vertexShader = shader.vertexShader.replace(
      "void main() {",
      `varying vec3 litAt;
      void main() {
        litAt = position.y < 0.5 ? instanceStart : instanceEnd;`
    )
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `varying vec3 litAt;\n${LIT}\nvoid main() {`)
      .replace(
        "gl_FragColor = vec4( diffuseColor.rgb, alpha );",
        `gl_FragColor = vec4( diffuseColor.rgb, alpha * mix(${LIGHT.edge.toFixed(3)}, 1.0, lit(litAt, 1.0)) );`
      )
  }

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
 * All that it is drawn with: its sides, and its edges in front and behind. And what is
 * kept of it from one drawing to the next: the box it is, which of its corners was
 * last the far one, and where the light on it is.
 */
function make(order: number) {
  const light: Light = {
    lightAcross: { value: new THREE.Vector3(1, 0, 0) },
    lightNow: { value: new THREE.Vector2() },
  }
  const line = (dashed: boolean) => {
    const made = new LineMaterial({
      linewidth: dashed ? DRAWN.fine : DRAWN.width,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      dashed,
    })
    made.onBeforeCompile = edgeInTheLight(light)
    return made
  }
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
  const sides = new THREE.Mesh(
    SIDES,
    new THREE.ShaderMaterial({
      uniforms: {
        colour: { value: new THREE.Color() },
        left: { value: 1 },
        ...light,
      },
      vertexShader: /* glsl */ `
        varying vec3 at;
        void main() {
          at = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 colour;
        uniform float left;
        varying vec3 at;
        ${LIT}
        void main() {
          float much = ${LIGHT.side.toFixed(3)} + ${LIGHT.lit.toFixed(3)} * lit(at, -1.0);
          gl_FragColor = vec4(colour, much * left);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  )
  for (const object of [sides, behind, front]) {
    object.raycast = NOT_PICKED
    object.frustumCulled = false
    object.renderOrder = order
  }
  return {
    front,
    behind,
    sides,
    light,
    lengths,
    lot,
    far: 0,
    box: standing(new THREE.Vector3(...SHAPES[0]), new THREE.Box3()),
    shape: new THREE.Vector3(),
    size: new THREE.Vector3(),
    middle: new THREE.Vector3(),
    eye: new THREE.Vector3(),
    across: new THREE.Vector3(),
    up: new THREE.Vector3(),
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
      sides.material.dispose()
    },
  }
}

/**
 * The box: as `model` is null, on the ground and changing shape, for as long as a first
 * model is being made; and once there is the box that model fills, closing on it and
 * coming up, and then gone. As it comes up the model is there under its lid, the shape
 * it is, and none of it above: `laid` is the plane that is up to, which the sketch of
 * the model is drawn as far as. `onOpened` is called when all of the model is there.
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
    group.add(made.sides, made.behind, made.front)
    drawn.current = made
    invalidate()
    return () => {
      group.remove(made.sides, made.behind, made.front)
      made.dispose()
      drawn.current = null
    }
  }, [order, invalidate])
  React.useEffect(() => {
    const made = drawn.current
    if (!made) return
    made.front.material.color.copy(colour)
    made.behind.material.color.copy(colour)
    made.sides.material.uniforms.colour.value.copy(colour)
    invalidate()
  }, [colour, order, invalidate])

  // All of every sketch is there again, whenever the box is not there to lay one down.
  React.useEffect(
    () => () => {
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

  useFrame(({ camera, size: view }) => {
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
    // How much of the model a pixel is, at the middle of the box: which is what a dot
    // is as long as, that is to be the same in the view from near and from far.
    const lens = camera as THREE.PerspectiveCamera
    const pixel = flat
      ? ((camera as THREE.OrthographicCamera).top -
          (camera as THREE.OrthographicCamera).bottom) /
        camera.zoom /
        view.height /
        group.parent.matrixWorld.getMaxScaleOnAxis()
      : (2 * eye.length() * Math.tan(THREE.MathUtils.degToRad(lens.fov) / 2)) /
        lens.zoom /
        view.height
    made.behind.material.dashSize = pixel * DRAWN.dot
    made.behind.material.gapSize = pixel * DRAWN.gap

    // Where across the box a place in it is, as it is seen: from none at the side of it
    // that is furthest left in the view to 1 at the one furthest right, leaning. And how
    // far round the light has come, which for whoever has asked for less to move is
    // where it is in the middle of the box, and stays.
    const { across, up } = made
    across.setFromMatrixColumn(camera.matrixWorld, 0)
    up.setFromMatrixColumn(camera.matrixWorld, 1)
    across
      .addScaledVector(up, LIGHT.lean)
      .transformDirection(made.seen)
      .multiply(size)
    const reach = Math.abs(across.x) + Math.abs(across.y) + Math.abs(across.z)
    const before =
      Math.min(across.x, 0) + Math.min(across.y, 0) + Math.min(across.z, 0)
    made.light.lightAcross.value.copy(across).divideScalar(reach || 1)
    made.light.lightNow.value.set(
      -before / (reach || 1),
      still ? 0 : ((at - began.current) / 1000 / LIGHT.every) % 1
    )

    made.front.material.opacity = DRAWN.front * left
    made.behind.material.opacity = DRAWN.behind * left
    made.sides.material.uniforms.left.value = left
    if (moving) invalidate()
  })

  return <group ref={frame} userData={PASSING} />
}
