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

/** Pixels a side: twice the size it is shown at, for sharp screens. */
const PICTURE = 240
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
