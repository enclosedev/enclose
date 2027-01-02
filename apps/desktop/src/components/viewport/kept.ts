// The models of the projects lately turned away from, kept as they were loaded, so that
// turning back to one shows it at once, and does not load it all over again. They are
// kept up to so much memory, as chosen in the settings (General, Memory): the one turned
// away from longest ago goes first. A model is let go of once it is neither on screen
// nor kept. And a project pointed at in the sidebar has its model loaded ahead, into
// the same keeping, so that it is there by the time it is clicked.
import { readModel } from "@/lib/model"
import { usePreferences } from "@/lib/preferences"
import { useStore } from "@/lib/store"
import { disposeModel, loadModel, type LoadedModel } from "./load"

/** A project's model as it was kept, and the revision of the project it was loaded at. */
export type Kept = { loaded: LoadedModel; revision: number }

/**
 * Keeping models up to so much memory: `limit`, in bytes, as it is now. What is about
 * to be shown (`spared`, a project's id) is not let go of, nor counted against it.
 */
export function keeper({
  limit,
  spared,
  size,
  dispose,
}: {
  limit: () => number
  spared: () => string | null
  size: (loaded: LoadedModel) => number
  dispose: (loaded: LoadedModel) => void
}) {
  /** by project, the one turned away from longest ago first */
  const kept = new Map<string, Kept & { bytes: number }>()
  /** the models on screen, and how many times over */
  const showing = new Map<LoadedModel, number>()

  const isKept = (loaded: LoadedModel) =>
    [...kept.values()].some((one) => one.loaded === loaded)
  /** Done with it, unless it is on screen or kept. */
  const letGo = (loaded: LoadedModel) => {
    if (!showing.has(loaded) && !isKept(loaded)) dispose(loaded)
  }

  /** Let go of the oldest until what is kept is within the limit. */
  const trim = () => {
    const most = limit()
    const not = spared()
    let total = 0
    for (const [id, one] of kept) if (id !== not) total += one.bytes
    for (const [id, one] of [...kept]) {
      if (total <= most) break
      if (id === not) continue
      kept.delete(id)
      total -= one.bytes
      letGo(one.loaded)
    }
  }

  return {
    /** The project's kept model, if there is one. */
    get(id: string): Kept | null {
      const one = kept.get(id)
      return one ? { loaded: one.loaded, revision: one.revision } : null
    },
    /** A model is on screen: it is no longer kept, but had. */
    show(loaded: LoadedModel) {
      showing.set(loaded, (showing.get(loaded) ?? 0) + 1)
      for (const [id, one] of kept) if (one.loaded === loaded) kept.delete(id)
    },
    /**
     * And off it: done with, unless it is kept meanwhile or shown again. (That is
     * waited for a moment, as what is put away and what is brought up in its place, or
     * the same brought up again, are told of one after the other.)
     */
    hide(loaded: LoadedModel) {
      const left = (showing.get(loaded) ?? 0) - 1
      if (left > 0) return void showing.set(loaded, left)
      showing.delete(loaded)
      queueMicrotask(() => letGo(loaded))
    },
    /**
     * Keep a project's model, loaded at that revision, in place of any it had kept: not
     * the empty ground that stands in for none, nor one bigger than all there is room for.
     */
    keep(id: string, loaded: LoadedModel, revision: number) {
      const had = kept.get(id)
      kept.delete(id)
      if (had && had.loaded !== loaded) letGo(had.loaded)
      const bytes = size(loaded)
      if (loaded.standIn || bytes > limit()) return letGo(loaded)
      kept.set(id, { loaded, revision, bytes })
      trim()
    },
    /** Let go of what is kept of a project that is gone. */
    forget(id: string) {
      const had = kept.get(id)
      if (!had) return
      kept.delete(id)
      letGo(had.loaded)
    },
    /** The projects there are models kept of. */
    ids: () => [...kept.keys()],
    /** How much memory what is kept takes, bytes. */
    bytes: () => [...kept.values()].reduce((all, one) => all + one.bytes, 0),
    trim,
  }
}

/** How much memory each model takes, as worked out once. */
const sizes = new WeakMap<LoadedModel, number>()

/**
 * How much memory a model takes, in bytes, near enough: its meshes, the trees what is
 * under the pointer is found by, and its lines. Meshes it has more than once count once.
 */
export function sizeOf(loaded: LoadedModel): number {
  const known = sizes.get(loaded)
  if (known !== undefined) return known
  let bytes = 0
  const seen = new Set<unknown>()
  for (const part of loaded.parts) {
    if (seen.has(part.skins)) continue
    seen.add(part.skins)
    bytes +=
      part.edges.byteLength +
      part.contours.ends.byteLength +
      part.contours.ways.byteLength
    for (const { geometry, faceOf } of part.skins) {
      bytes += faceOf.byteLength + (geometry.index?.array.byteLength ?? 0)
      for (const attribute of Object.values(geometry.attributes))
        bytes += attribute.array.byteLength
      // (the tree's own buffers are not in its types)
      const tree = geometry.boundsTree as unknown as
        | { _roots?: ArrayBuffer[]; _indirectBuffer?: ArrayBufferView }
        | undefined
      for (const root of tree?._roots ?? []) bytes += root.byteLength
      bytes += tree?._indirectBuffer?.byteLength ?? 0
    }
  }
  sizes.set(loaded, bytes)
  return bytes
}

const MB = 1_000_000

/** The app's own keeping of models. */
export const models = keeper({
  limit: () => usePreferences.getState().keptModels * MB,
  // (the project opened is about to have its kept model on screen)
  spared: () => useStore.getState().activeId,
  size: sizeOf,
  dispose: disposeModel,
})

// less room let go of at once; and what was kept of a project that is gone with it
usePreferences.subscribe((now, was) => {
  if (now.keptModels !== was.keptModels) models.trim()
})
useStore.subscribe((now, was) => {
  if (now.projects === was.projects) return
  for (const id of models.ids())
    if (!now.projects.some((project) => project.id === id)) models.forget(id)
})

/** The models that were loaded ahead, rather than kept as their projects were left. */
const loadedAhead = new WeakSet<LoadedModel>()
/** Whether a model was loaded ahead, as its project was pointed at. */
export const wasLoadedAhead = (loaded: LoadedModel) => loadedAhead.has(loaded)

/** The project whose model is being loaded ahead, and the one to load after it. */
let ahead: string | null = null
let next: string | null = null

/**
 * Load a project's model ahead of its being opened, into what is kept: unless it is
 * kept as it is already, it is open, or it has no model to load. One at a time: the
 * last asked for while one is loading is loaded after it, and none of the others.
 */
export function loadAhead(id: string) {
  if (usePreferences.getState().keptModels === 0) return
  if (ahead !== null) {
    if (ahead !== id) next = id
    return
  }
  const { projects, activeId } = useStore.getState()
  const project = projects.find((one) => one.id === id)
  if (
    !project ||
    id === activeId ||
    project.manifest === null ||
    project.bringingIn !== null ||
    models.get(id)?.revision === project.revision
  )
    return
  ahead = id
  const { revision } = project
  void (async () => {
    const source = await window.cad.model.read(id)
    if (!source) return
    const loaded = await loadModel(
      readModel(source.manifest),
      source.baseUrl,
      revision,
      () => {}
    )
    // opened meanwhile: it is loading for itself, with the same meshes
    if (useStore.getState().activeId === id) disposeModel(loaded)
    else {
      loadedAhead.add(loaded)
      models.keep(id, loaded, revision)
    }
  })()
    .catch(() => {
      // it is loaded as it is opened instead, and says there what is wrong
    })
    .finally(() => {
      ahead = null
      const then = next
      next = null
      if (then) loadAhead(then)
    })
}

/** How long the pointer is to stay on a project before its model is loaded ahead, ms. */
const DWELL_MS = 150
let dwell: ReturnType<typeof setTimeout> | undefined

/**
 * The pointer has come onto a project in the sidebar: its model is loaded ahead, if
 * the pointer stays (see `passedOff`), and is not just passing over on its way.
 */
export function pointedAt(id: string) {
  clearTimeout(dwell)
  dwell = setTimeout(() => loadAhead(id), DWELL_MS)
}

/** And gone off it again. */
export function passedOff() {
  clearTimeout(dwell)
}
