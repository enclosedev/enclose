import { describe, expect, it, vi } from "vitest"

import type { LoadedModel } from "./load"

// (the app's own keeping is wired to the window's store and preferences, and to three:
// what is tried here is the keeping by itself)
vi.mock("@/lib/store", () => ({
  useStore: {
    getState: () => ({ activeId: null, projects: [] }),
    subscribe: () => () => {},
  },
}))
vi.mock("@/lib/preferences", () => ({
  usePreferences: {
    getState: () => ({ keptModels: 500 }),
    subscribe: () => () => {},
  },
}))
vi.mock("./load", () => ({ disposeModel: () => {}, loadModel: () => {} }))

const { keeper } = await import("./kept")

/** A model taking so many bytes. */
const model = (bytes: number, standIn = false) =>
  ({
    bytes,
    parts: [],
    ...(standIn ? { standIn } : {}),
  }) as unknown as LoadedModel

/** A keeping of models up to `limit` bytes, and what it has let go of. */
function keeping(limit = 100, spared: string | null = null) {
  const disposed: LoadedModel[] = []
  const models = keeper({
    limit: () => limit,
    spared: () => spared,
    size: (loaded) => (loaded as unknown as { bytes: number }).bytes,
    dispose: (loaded) => void disposed.push(loaded),
  })
  return { models, disposed }
}

/** Until what is waited for a moment for has been done. */
const settled = () => new Promise<void>((resolve) => queueMicrotask(resolve))

describe("keeping models", () => {
  it("keeps the model a project is turned away from, until it is shown again", async () => {
    const { models, disposed } = keeping()
    const a = model(10)
    models.show(a)
    models.hide(a)
    models.keep("a", a, 3)
    await settled()
    expect(disposed).toEqual([])
    expect(models.get("a")).toEqual({ loaded: a, revision: 3 })
    models.show(a)
    expect(models.get("a")).toBeNull()
    expect(models.bytes()).toBe(0)
  })

  it("lets go of a model off screen that is not kept", async () => {
    const { models, disposed } = keeping()
    const a = model(10)
    models.show(a)
    models.hide(a)
    await settled()
    expect(disposed).toEqual([a])
  })

  it("lets nothing go as a model is put away and brought straight back", async () => {
    // (as React does in development: every effect is undone and done again)
    const { models, disposed } = keeping()
    const a = model(10)
    models.show(a)
    models.hide(a)
    models.keep("a", a, 1)
    models.show(a)
    await settled()
    expect(disposed).toEqual([])
    expect(models.get("a")).toBeNull()
  })

  it("lets the oldest go first once there are more than there is room for", () => {
    const { models, disposed } = keeping(100)
    const [a, b, c] = [model(40), model(40), model(40)]
    models.keep("a", a, 0)
    models.keep("b", b, 0)
    models.keep("c", c, 0)
    expect(models.ids()).toEqual(["b", "c"])
    expect(disposed).toEqual([a])
  })

  it("does not let go of the one about to be shown, nor count it", () => {
    const { models, disposed } = keeping(100, "a")
    const [a, b, c] = [model(60), model(60), model(40)]
    models.keep("a", a, 0)
    models.keep("b", b, 0)
    models.keep("c", c, 0)
    expect(models.ids()).toEqual(["a", "b", "c"])
    expect(disposed).toEqual([])
  })

  it("keeps neither the cube that stands in for a model nor one too big", () => {
    const { models, disposed } = keeping(100)
    const cube = model(1, true)
    const big = model(101)
    models.keep("a", cube, 0)
    models.keep("b", big, 0)
    expect(models.ids()).toEqual([])
    expect(disposed).toEqual([cube, big])
  })

  it("keeps a project's newer model in place of the one it had", () => {
    const { models, disposed } = keeping()
    const [old, now] = [model(10), model(10)]
    models.keep("a", old, 1)
    models.keep("a", now, 2)
    expect(models.get("a")).toEqual({ loaded: now, revision: 2 })
    expect(disposed).toEqual([old])
  })

  it("keeps nothing with no room for any, and forgets a project that is gone", () => {
    const none = keeping(0)
    const a = model(10)
    none.models.keep("a", a, 0)
    expect(none.disposed).toEqual([a])

    const { models, disposed } = keeping()
    const b = model(10)
    models.keep("b", b, 0)
    models.forget("b")
    expect(models.ids()).toEqual([])
    expect(disposed).toEqual([b])
  })
})
