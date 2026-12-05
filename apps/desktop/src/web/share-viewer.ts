// A shared project's model, on its page on Enclose Cloud (/p/<id>): drawn as the view
// draws it in Solid, in the dark look, from the same files the app reads (the manifest,
// each part's mesh and edges, and the colours given by hand), and with the same code to
// read them, colour them and light them. It can be turned, zoomed and pulled apart, and
// nothing more: no picking, no cuts, no Render.
//
// Built on its own (scripts/share-viewer.mjs) into apps/cloud/public/viewer/, as a script
// that gives `EncloseViewer`; the page's own script says what to draw and where.
import * as THREE from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { LineMaterial } from "three/addons/lines/LineMaterial.js"
import { LineSegments2 } from "three/addons/lines/LineSegments2.js"
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js"

import { lighting } from "@/components/viewport/light"
import { onlyWhereItTurns } from "@/components/viewport/lines"
import {
  disposeModel,
  loadModel,
  type LoadedModel,
  type LoadedPart,
} from "@/components/viewport/load"
import { EDGE, finish, skinColour } from "@/components/viewport/paint"
import { readModel } from "@/lib/model"
import { COLOURS_FILE, readLooks } from "@shared/colours-format"

/** As the view has them (see viewport/rig.tsx). */
const FOV = 30
const REACH = { nearest: 0.02, furthest: 40 }
/** Where the camera sits when a model opens: front right, looking down on it (model axes). */
const HOME = new THREE.Vector3(0.5, -0.62, 0.6).normalize()
/** How much of the view's height, or width, the model fills when it opens. */
const FILL = 0.78
/** How far its surfaces are pushed back, so that its edges are drawn over them. */
const BEHIND_EDGES = {
  polygonOffset: true,
  polygonOffsetFactor: 1.5,
  polygonOffsetUnits: 1.5,
}
/** A clear part, as glass: how much of it is seen. */
const GLASS = 0.22

/** What a model is drawn in, made for one and let go of with it. */
type Drawn = {
  root: THREE.Group
  parts: { object: THREE.Group; home: THREE.Vector3; away: THREE.Vector3 }[]
  let: () => void
}

function partOf(
  loaded: LoadedPart,
  chosen: string | null,
  made: (THREE.Material | THREE.BufferGeometry)[]
): THREE.Group {
  const object = new THREE.Group()
  const position = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  loaded.home.decompose(position, quaternion, new THREE.Vector3())
  object.position.copy(position)
  object.quaternion.copy(quaternion)
  const clear = loaded.part.clear
  for (const skin of loaded.skins) {
    const material = new THREE.MeshStandardMaterial({
      color: skinColour(loaded, skin, true, chosen, "dark"),
      ...finish(loaded),
      side: THREE.DoubleSide,
      ...BEHIND_EDGES,
      ...(clear
        ? { transparent: true, opacity: GLASS, depthWrite: false }
        : {}),
    })
    made.push(material)
    const mesh = new THREE.Mesh(skin.geometry, material)
    if (clear) mesh.renderOrder = 1
    object.add(mesh)
  }
  if (loaded.edges.length > 0) {
    const geometry = new LineSegmentsGeometry().setPositions(loaded.edges)
    const material = new LineMaterial({
      color: EDGE,
      linewidth: 1,
      transparent: true,
      opacity: clear ? 0.28 : 0.85,
      depthWrite: false,
    })
    made.push(geometry, material)
    const lines = new LineSegments2(geometry, material)
    lines.renderOrder = 2
    object.add(lines)
  }
  // the outlines of its curved faces, where they turn from the eye
  const { ends, ways } = loaded.contours
  if (ends.length > 0) {
    const geometry = new LineSegmentsGeometry().setPositions(ends)
    const each = new THREE.InstancedInterleavedBuffer(ways, 6, 1)
    geometry.setAttribute(
      "wayA",
      new THREE.InterleavedBufferAttribute(each, 3, 0)
    )
    geometry.setAttribute(
      "wayB",
      new THREE.InterleavedBufferAttribute(each, 3, 3)
    )
    const material = new LineMaterial({
      color: EDGE,
      linewidth: 1,
      transparent: true,
      opacity: clear ? 0.28 : 0.85,
      depthWrite: false,
    })
    material.onBeforeCompile = onlyWhereItTurns
    made.push(geometry, material)
    const lines = new LineSegments2(geometry, material)
    lines.renderOrder = 2
    object.add(lines)
  }
  return object
}

function draw(loaded: LoadedModel, colours: Record<string, string>): Drawn {
  const made: (THREE.Material | THREE.BufferGeometry)[] = []
  // the model is Z up, the world Y up
  const root = new THREE.Group()
  root.rotation.x = -Math.PI / 2
  const parts = loaded.parts.map((part) => {
    const object = partOf(part, colours[part.part.id] ?? null, made)
    root.add(object)
    return { object, home: object.position.clone(), away: part.away.clone() }
  })
  return {
    root,
    parts,
    let: () => {
      for (const one of made) one.dispose()
      disposeModel(loaded)
    },
  }
}

export type Shown = {
  /** Pull it apart, 0 together to 1 all the way. */
  apart: (amount: number) => void
  /** Back to where it opened. */
  home: () => void
  dispose: () => void
}

export type Asked = {
  /** Where the project's files are, ending in "/": each is that, then its path in the project. */
  base: string
  /** Its manifest, in the project. */
  model: string
  onProgress?: (done: number, total: number) => void
  /**
   * How far over to the right the middle of what is seen is, in pixels: by half of what
   * the page lays over the view at its left, so the model is in the middle of what is left.
   */
  shift?: () => number
  /** And how far up, by half of what the page lays over it at its foot. */
  lift?: () => number
}

async function json(url: string): Promise<unknown> {
  const response = await fetch(url)
  if (!response.ok)
    throw new Error(`Couldn't load ${url} (${response.status}).`)
  return response.json()
}

/** Whether the browser can draw it at all. */
export function canDraw(): boolean {
  try {
    const canvas = document.createElement("canvas")
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"))
  } catch {
    return false
  }
}

/** Draw a project's model in `container`, which it fills. */
export async function show(
  container: HTMLElement,
  { base, model: manifest, onProgress, shift, lift }: Asked
): Promise<Shown> {
  const model = readModel(await json(base + manifest))
  const colours = readLooks(
    await json(base + COLOURS_FILE).catch(() => ({}))
  ).colours
  // (the manifest names its files from where it is)
  const from = base + manifest.slice(0, manifest.lastIndexOf("/") + 1)
  const loaded = await loadModel(model, from, 0, (done, total) =>
    onProgress?.(done, total)
  )
  const drawn = draw(loaded, colours)

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  // as the app's canvas has it
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.domElement.style.display = "block"
  renderer.domElement.style.width = "100%"
  renderer.domElement.style.height = "100%"
  renderer.domElement.style.touchAction = "none"
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.add(drawn.root)
  const { lights, follow } = lighting()
  scene.add(...lights)

  // where it is, assembled, in the world
  const sphere = loaded.box
    .clone()
    .applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
    .getBoundingSphere(new THREE.Sphere())
  const radius = Math.max(sphere.radius, 1)
  const camera = new THREE.PerspectiveCamera(
    FOV,
    1,
    radius * REACH.nearest * 0.25,
    radius * REACH.furthest * 2
  )
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.12
  controls.minDistance = radius * REACH.nearest * 4
  controls.maxDistance = radius * REACH.furthest
  controls.zoomToCursor = true

  const homeWay = new THREE.Vector3(HOME.x, HOME.z, -HOME.y)
  const fit = () => {
    const { clientWidth: width, clientHeight: height } = container
    const tall = Math.max(height, 1)
    const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
    // far enough that the sphere fills FILL of the narrower way across what is left
    const across =
      half *
      Math.min(
        (height - 2 * (lift?.() ?? 0)) / tall,
        (width - 2 * (shift?.() ?? 0)) / tall
      )
    return radius / (across * FILL)
  }
  const goHome = () => {
    controls.target.copy(sphere.center)
    camera.position.copy(sphere.center).addScaledVector(homeWay, fit())
    camera.lookAt(sphere.center)
    controls.update()
  }

  let dirty = true
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = container
    if (width === 0 || height === 0) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    const over = shift?.() ?? 0
    const up = lift?.() ?? 0
    if (over > 0 || up > 0)
      camera.setViewOffset(width, height, -over, up, width, height)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
    dirty = true
  }
  resize()
  goHome()
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  controls.addEventListener("change", () => (dirty = true))

  // pulled apart, eased toward what was asked
  let apart = 0
  let apartTo = 0
  let frame = 0
  let last = performance.now()
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick)
    const delta = Math.min((now - last) / 1000, 0.05)
    last = now
    if (controls.update()) dirty = true
    if (apart !== apartTo) {
      const next = THREE.MathUtils.damp(apart, apartTo, 9, delta)
      apart = Math.abs(next - apartTo) < 0.0005 ? apartTo : next
      for (const part of drawn.parts)
        part.object.position.copy(part.home).addScaledVector(part.away, apart)
      dirty = true
    }
    if (!dirty) return
    dirty = false
    follow(camera, controls.target)
    renderer.render(scene, camera)
  }
  frame = requestAnimationFrame(tick)

  return {
    apart: (amount) => {
      apartTo = Math.min(1, Math.max(0, amount))
    },
    home: () => {
      goHome()
      dirty = true
    },
    dispose: () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      drawn.let()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
