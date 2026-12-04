// The Test cards on the project map, beside the boards plugged in whose firmware has
// tests: what each one's run says, as the app's own process tells it (electron/bench.ts).
import { create } from "zustand"

import type { BenchStarted } from "@shared/api"
import {
  benchKey,
  sharedRun,
  type BenchEnd,
  type BenchLine,
} from "@shared/bench-format"

/** How many lines of a run are kept to be shown: the last of them. */
const MOST_LINES = 2000

/** A run of a test on a board: going, or over and still shown until the next. */
export type BenchRun = {
  /** this run, as the app's process tells of it */
  id: string
  /** the test, by its id and its name */
  test: string
  name: string
  lines: BenchLine[]
  /** how it ended, once it has */
  end: BenchEnd | null
}

/** A script test waiting to be let run: what it runs, and where. */
export type BenchAsk = {
  key: string
  projectId: string
  firmware: string
  port: string
  test: string
  name: string
  command: string
  words: string[]
  folder: string
  /** what the script is as the user is asked of it, which is what they let run */
  hash: string
}

type BenchState = {
  runs: Record<string, BenchRun>
  /** the script test the user is being asked to let run, while they are */
  asking: BenchAsk | null
  run(given: {
    projectId: string
    firmware: string
    port: string
    test: string
    name: string
    allow?: string
  }): Promise<void>
  stop(projectId: string, firmware: string): void
  answer(allowed: boolean): void
}

/** A run that has begun, before the app's process has said anything of it. */
const begun = (test: string, name: string): BenchRun => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  test,
  name,
  lines: [],
  end: null,
})

export const useBench = create<BenchState>((set, get) => ({
  runs: {},
  asking: null,

  async run(given) {
    const key = benchKey(given.projectId, given.firmware)
    const was = get().runs[key]
    const run = begun(given.test, given.name)
    set((state) => ({ runs: { ...state.runs, [key]: run } }))
    const started = await window.cad.bench
      .start({
        projectId: given.projectId,
        firmware: given.firmware,
        port: given.port,
        test: given.test,
        run: run.id,
        allow: given.allow,
      })
      .catch((error: unknown): BenchStarted => ({
        ok: false,
        said: `It did not start: ${error instanceof Error ? error.message : String(error)}`,
      }))
    if (started.ok) return
    if ("ask" in started) {
      // (what was shown stays, until it is let run)
      set((state) => ({
        runs: was
          ? { ...state.runs, [key]: was }
          : Object.fromEntries(
              Object.entries(state.runs).filter(([one]) => one !== key)
            ),
        asking: { key, ...given, ...started.ask },
      }))
      return
    }
    set((state) => ({
      runs: {
        ...state.runs,
        [key]: {
          ...run,
          lines: [{ at: Date.now(), from: "app", text: started.said }],
          end: { how: "failed", said: started.said },
        },
      },
    }))
  },

  stop(projectId, firmware) {
    void window.cad.bench.stop(projectId, firmware)
    // (ended here too: where nothing is listening for how it ended, as when the map
    // is closed, it would be shown going still)
    const key = benchKey(projectId, firmware)
    set((state) => {
      const run = state.runs[key]
      if (!run || run.end) return state
      return {
        runs: {
          ...state.runs,
          [key]: { ...run, end: { how: "stopped", said: "Stopped" } },
        },
      }
    })
  },

  answer(allowed) {
    const asked = get().asking
    set({ asking: null })
    if (allowed && asked)
      void get().run({
        projectId: asked.projectId,
        firmware: asked.firmware,
        port: asked.port,
        test: asked.test,
        name: asked.name,
        allow: asked.hash,
      })
  },
}))

/** What a run says, and how it ends, as the app's process tells them. */
export function listenToBench() {
  const offLines = window.cad.bench.onLines((key, id, lines) =>
    useBench.setState((state) => {
      const run = state.runs[key]
      if (run?.id !== id) return state
      return {
        runs: {
          ...state.runs,
          [key]: { ...run, lines: [...run.lines, ...lines].slice(-MOST_LINES) },
        },
      }
    })
  )
  const offEnded = window.cad.bench.onEnded((key, id, end) =>
    useBench.setState((state) => {
      const run = state.runs[key]
      if (run?.id !== id) return state
      return { runs: { ...state.runs, [key]: { ...run, end } } }
    })
  )
  return () => {
    offLines()
    offEnded()
  }
}

/** A run, as it goes with a message: what the chip on the message box holds. */
export const runShared = (run: BenchRun) => sharedRun(run.lines)
