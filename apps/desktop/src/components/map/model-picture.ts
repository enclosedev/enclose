// A picture of each project's model, for its card on the project map: all of it, from
// where the view opens on it (the front right, and above), in the colours the user gave
// its parts. The app draws it itself, off screen, by a renderer of its own that is thrown
// away when it is done, and draws it again when the model is built again, its colours are
// changed, or the window goes into the other theme: never the agent.
import * as React from "react"
import * as THREE from "three"

import type { Project } from "@shared/api"
import { solidColours } from "@shared/materials"
import { keptPictures } from "@/components/pcb/kept"
import { loadOffScreen } from "@/components/viewport/elsewhere"
import { disposeModel } from "@/components/viewport/load"
import { HOME_DIRECTION, toWorld } from "@/components/viewport/rig"
import { frame, stage, standing } from "@/components/viewport/thumbnails"
import { useThemeColors } from "@/lib/css-color"
import { useStore } from "@/lib/store"

/** Pixels a side: twice the size it is shown at (200), for sharp screens. */
const PICTURE = 400
/** How much of its picture the model fills. */
const FILL = 0.9
/** Where it is seen from, as the view opens on it. */
const FROM = toWorld(HOME_DIRECTION).normalize()

/**
 * The pictures drawn, by the project, the model's revision, and how it was coloured (as
 * JSON): those of a revision before the latest are let go of.
 */
const pictured = keptPictures(24)
/** They are drawn one at a time: loading a model is no small thing. */
let drawing: Promise<void> = Promise.resolve()

/**
 * Puts the model in the middle of its picture as it is seen, filling it: what `frame`
 * does by the box around it, which a model that is mostly empty space (a pole with a
 * cable along the floor) fills only in a corner. The camera, turned as `frame` turns it,
 * is moved across to the middle of every point of the model as it lands in the picture,
 * and its picture made as wide as they reach.
 */
function fitSeen(
  camera: THREE.OrthographicCamera,
  root: THREE.Object3D,
  fill: number
) {
  const seen = new THREE.Box2(
    new THREE.Vector2(Infinity, Infinity),
    new THREE.Vector2(-Infinity, -Infinity)
  )
  const point = new THREE.Vector3()
  const flat = new THREE.Vector2()
  const toCamera = new THREE.Matrix4()
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments))
      return
    const at = (object.geometry as THREE.BufferGeometry).getAttribute(
      "position"
    )
    if (!at) return
    toCamera.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld)
    for (let i = 0; i < at.count; i++) {
      point.fromBufferAttribute(at, i).applyMatrix4(toCamera)
      seen.expandByPoint(flat.set(point.x, point.y))
    }
  })
  if (seen.isEmpty()) return
  const middle = seen.getCenter(new THREE.Vector2())
  const size = seen.getSize(new THREE.Vector2())
  const half = Math.max(size.x, size.y, 1e-6) / 2 / fill
  // (across, in the picture's own right and up: how far the camera is is left as it was)
  camera.position
    .addScaledVector(
      new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0),
      middle.x
    )
    .addScaledVector(
      new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1),
      middle.y
    )
  Object.assign(camera, { left: -half, right: half, top: half, bottom: -half })
  camera.updateMatrixWorld(true)
  camera.updateProjectionMatrix()
}

/** A picture of a project's model, as a data URL: null where it would not load. */
async function draw(project: Project, dark: boolean): Promise<string | null> {
  const loaded = await loadOffScreen(project).catch(() => null)
  if (!loaded) return null
  const { colours, materials } = useStore.getState()
  const given = solidColours(
    colours[project.id] ?? {},
    materials[project.id] ?? {}
  )
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(2)
  renderer.setSize(PICTURE / 2, PICTURE / 2, false)
  renderer.setClearColor(0x000000, 0)
  const { scene, root } = stage()
  const stood = loaded.parts.map((part) =>
    standing(part, dark, given[part.part.id])
  )
  try {
    for (const { holder } of stood) root.add(holder)
    root.updateMatrixWorld(true)
    const camera = new THREE.OrthographicCamera()
    frame(camera, new THREE.Box3().setFromObject(root), FROM, FILL)
    fitSeen(camera, root, FILL)
    renderer.render(scene, camera)
    return renderer.domElement.toDataURL("image/png")
  } finally {
    for (const { dispose } of stood) dispose()
    disposeModel(loaded)
    renderer.dispose()
    renderer.forceContextLoss()
  }
}

/**
 * The picture of a project's model, once it has been drawn: drawn again as it is built
 * again, coloured otherwise, or the theme changes. Undefined until then, and for a
 * project with no model.
 */
export function useModelPicture(project: Project | undefined) {
  // (counts the pictures drawn since this was up, to show each as it is drawn)
  const [, setDrawn] = React.useState(0)
  const colours = useStore((state) =>
    project ? state.colours[project.id] : undefined
  )
  const materials = useStore((state) =>
    project ? state.materials[project.id] : undefined
  )
  // (the theme, which a model is drawn otherwise in)
  useThemeColors()
  const dark = document.documentElement.classList.contains("dark")
  const how = JSON.stringify([dark, colours ?? {}, materials ?? {}])
  const id = project?.id
  const revision = project?.revision
  const modelled = project ? project.manifest !== null : false
  React.useEffect(() => {
    if (id === undefined || revision === undefined || !modelled) return
    let stopped = false
    if (pictured.has(id, revision, how)) return
    drawing = drawing.then(async () => {
      if (stopped) return
      if (!pictured.has(id, revision, how)) {
        // (the project as it is now: the one listed when this was asked may have gone)
        const now = useStore.getState().projects.find((one) => one.id === id)
        if (!now || now.revision !== revision) return
        const url = await draw(now, dark)
        if (!url) return
        pictured.set(id, revision, how, url)
      }
      if (!stopped) setDrawn((count) => count + 1)
    })
    return () => {
      stopped = true
    }
  }, [id, revision, modelled, how, dark])
  return project && project.manifest !== null
    ? pictured.get(project.id, project.revision, how)
    : undefined
}
