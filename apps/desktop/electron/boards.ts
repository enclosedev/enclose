// A project's circuit boards, as the app's own process has them: found in the project's
// folder, with what has been built of each (see shared/board-format.ts). They are built
// there by an agent, with the app's kit/board.mjs: the app only reads them.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import type { BoardSummary } from "../shared/api"
import {
  AFTER,
  BOARD_FOLDER,
  BOARD_SOURCE,
  boardFileOf,
  BUILT_FOLDER,
  builtOf,
  calledFrom,
  layersOf,
  madeOf,
  MAKING_STEPS,
  MOST_BOARD_BYTES,
  MOST_BOARDS,
  MOST_CIRCUIT_BYTES,
  partsOf,
  readBoard,
  readBuilding,
  readCost,
  sizeOf,
  unsourcedOf,
  type BoardCost,
  type Building,
  type MadeOf,
  type MakingStep,
  type StepsGone,
} from "../shared/board-format"

/** The boards in a folder's pcb/, by what each is known by, in the order of their files. */
export function findBoards(root: string): string[] {
  let names: string[]
  try {
    names = fs.readdirSync(path.join(root, BOARD_FOLDER))
  } catch {
    return []
  }
  return names
    .map((name) => BOARD_SOURCE.exec(name)?.[1])
    .filter((id): id is string => id !== undefined)
    .sort()
    .slice(0, MOST_BOARDS)
}

/** When a file was last written (ms), and how big it is: null where there is none. */
function statOf(file: string): fs.Stats | null {
  try {
    return fs.statSync(file)
  } catch {
    return null
  }
}

/**
 * How a folder's boards stand, in a line: what has been written and built of each, and
 * when. It changes whenever any of that does, and is what they are watched by.
 */
export function boardsWritten(root: string): string {
  const folder = path.join(root, BOARD_FOLDER)
  return findBoards(root)
    .map((id) => {
      const { circuit, model, building, preview, cost } = builtOf(id)
      const files = [
        `${id}.circuit.tsx`,
        boardFileOf(id),
        circuit,
        model,
        building,
        preview,
        cost,
      ]
      const stamps = files.map((file) => {
        const stat = statOf(path.join(folder, file))
        return stat ? `${stat.mtimeMs}:${stat.size}` : "-"
      })
      return [id, ...stamps].join(":")
    })
    .join("|")
}

/**
 * How big a built board is, as `sizeOf` has it, the parts its BOM has no JLCPCB number
 * for (`unsourcedOf`), what it has on it (`madeOf`), and what each part of it is
 * (`partsOf`): read once for each time it is
 * built, since the boards are read again as often as a build says how far it has got.
 */
type Read = {
  size: [number, number] | null
  layers: number
  unsourced: string[]
  made: MadeOf
  parts: Record<string, string>
}
const reads = new Map<string, { at: number; read: Read }>()
function readAt(file: string, stat: fs.Stats): Read {
  const had = reads.get(file)
  if (had?.at === stat.mtimeMs) return had.read
  let read: Read = {
    size: null,
    layers: 2,
    unsourced: [],
    made: madeOf(null),
    parts: {},
  }
  if (stat.size <= MOST_CIRCUIT_BYTES)
    try {
      const circuit: unknown = JSON.parse(fs.readFileSync(file, "utf8"))
      read = {
        size: sizeOf(circuit),
        layers: layersOf(circuit),
        unsourced: unsourcedOf(circuit),
        made: madeOf(circuit),
        parts: partsOf(circuit),
      }
    } catch {
      // half written, or not tscircuit's: it is shown when it is built again
    }
  reads.set(file, { at: stat.mtimeMs, read })
  return read
}

/** What a board costs, as last reckoned (see kit/board-cost.mjs): read once each time. */
const costs = new Map<string, { at: number; cost: BoardCost | null }>()
function costAt(file: string): BoardCost | null {
  const stat = statOf(file)
  if (!stat) return null
  const had = costs.get(file)
  if (had?.at === stat.mtimeMs) return had.cost
  let cost: BoardCost | null = null
  if (stat.size <= MOST_CIRCUIT_BYTES)
    try {
      cost = readCost(JSON.parse(fs.readFileSync(file, "utf8")))
    } catch {
      // half written: it is read again when it is whole
    }
  costs.set(file, { at: stat.mtimeMs, cost })
  return cost
}

/** How far a board's build has got, where it is being built (see kit/board.mjs). */
function buildingAt(file: string): Building | null {
  try {
    return readBuilding(JSON.parse(fs.readFileSync(file, "utf8")), Date.now())
  } catch {
    return null
  }
}

/** A folder's boards as the list of them has it, in the order of their files. */
export function boardsIn(root: string): BoardSummary[] {
  const folder = path.join(root, BOARD_FOLDER)
  return findBoards(root).map((id): BoardSummary => {
    let name = calledFrom(id)
    let finished = true
    let revision: string | null = null
    let trouble: string | null = null
    const said = path.join(folder, boardFileOf(id))
    const told = statOf(said)
    if (told)
      try {
        if (told.size > MOST_BOARD_BYTES)
          throw new Error("The file is too long to say what a board is.")
        const board = readBoard(JSON.parse(fs.readFileSync(said, "utf8")))
        name = board.name ?? name
        finished = board.finished
        revision = board.revision
      } catch (error) {
        trouble = error instanceof Error ? error.message : String(error)
      }
    const files = builtOf(id)
    const built = statOf(path.join(folder, files.circuit))
    const there = (file: string) => statOf(path.join(folder, file)) !== null
    const preview = statOf(path.join(folder, files.preview))
    const written = statOf(path.join(folder, `${id}.circuit.tsx`))
    const read = built
      ? readAt(path.join(folder, files.circuit), built)
      : { size: null, layers: 2, unsourced: [] }
    const looked = preview && (!built || preview.mtimeMs > built.mtimeMs)
    return {
      id,
      name,
      finished,
      revision,
      built: built ? Math.round(built.mtimeMs) : null,
      size: read.size,
      // (as the board is drawn: from a quick look at it, where that is newer)
      layers: looked
        ? readAt(path.join(folder, files.preview), preview).layers
        : read.layers,
      model: there(files.model),
      step: there(files.step),
      gerbers: there(files.gerbers),
      outdated: !!built && !!written && written.mtimeMs > built.mtimeMs,
      unsourced: read.unsourced,
      building: buildingAt(path.join(folder, files.building)),
      preview: looked ? Math.round(preview.mtimeMs) : null,
      trouble,
      cost: costAt(path.join(folder, files.cost)),
    }
  })
}

/** The folder in a project's pcb/ that what is built of its boards goes in. */
export const builtFolder = (root: string) =>
  path.join(root, BOARD_FOLDER, BUILT_FOLDER)

/**
 * What each part of a board is, by its maker's number for it, as the board was last
 * built: none while it has not been.
 */
export function partsBuilt(root: string, id: string): Record<string, string> {
  const file = path.join(root, BOARD_FOLDER, builtOf(id).circuit)
  const built = statOf(file)
  return built ? readAt(file, built).parts : {}
}

/**
 * A board as it was last built: when (ms), and what it has on it. Null while it has not
 * been built.
 */
function lastBuilt(
  root: string,
  id: string
): { at: number; made: MadeOf } | null {
  const file = path.join(root, BOARD_FOLDER, builtOf(id).circuit)
  const built = statOf(file)
  return built ? { at: built.mtimeMs, made: readAt(file, built).made } : null
}

/** How the ways of routing a board that an agent tried out went, all told. */
export type Tries = {
  /** how many times the board was tried, or tried afresh once it had been changed */
  rounds: number
  /** how many ways were tried, and how long that took, in ms */
  tries: number
  took: number
  /** one of them routed, with nothing wrong */
  routed: boolean
}

/**
 * How the ways of routing a board that the agent of one job (`job`: its mark, see
 * leftovers.ts) tried out went, as the app's kit/board-try.mjs keeps count of them, in
 * the temporary folder (`temp`): none where it tried none.
 */
export function triesOf(id: string, job: string, temp = os.tmpdir()): Tries {
  const none = { rounds: 0, tries: 0, took: 0, routed: false }
  const folder = path.join(temp, "enclose-boards")
  let names: string[]
  try {
    names = fs.readdirSync(folder)
  } catch {
    return none
  }
  for (const name of names) {
    if (!name.endsWith(`-tries-${id}`)) continue
    try {
      const kept = JSON.parse(
        fs.readFileSync(path.join(folder, name, "tries.json"), "utf8")
      ) as {
        job: string | null
        rounds: { took: number; tries: { routed: boolean }[] }[]
      }
      if (kept.job !== job) continue
      const tries = kept.rounds.flatMap((round) => round.tries)
      return {
        rounds: kept.rounds.length,
        tries: tries.length,
        took: kept.rounds.reduce((sum, round) => sum + round.took, 0),
        routed: tries.some((one) => one.routed),
      }
    } catch {
      // nothing was kept there, or it does not read
    }
  }
  return none
}

/**
 * A board an agent is making, followed as it goes: which step of making it the agent is
 * at, as it says so (`say`), and each time it is built, what it has on it (see
 * `madeOf`). Where the agent says nothing of its steps, how far each build got says it
 * instead: a board built with its parts placed is being connected, and so on, only ever
 * forward. It is looked at after each thing the agent does, which is when a build of it
 * would be over, and once more at the end.
 */
export class Following {
  private readonly root: string
  private readonly id: string
  /** when it was last built (ms), as it was last looked at: null while it is not */
  private last: number | null
  /** the agent has said which step it is at: from then on, that is what goes */
  private told = false
  /** it had been built before it was begun on: a rough board, made in detail from */
  readonly rough: boolean
  /** how many times it has been built since */
  builds = 0
  /** what it has on it, as it was last built: null while it has not been */
  made: MadeOf | null
  /** the steps it has gone through since `since`, the one it is at last */
  readonly gone: StepsGone

  constructor(root: string, id: string, since: number) {
    this.root = root
    this.id = id
    const built = lastBuilt(root, id)
    this.last = built?.at ?? null
    this.rough = built !== null
    this.made = built?.made ?? null
    this.gone = [{ step: "placing", at: since }]
  }

  /** The step it is at now. */
  get step(): MakingStep {
    return this.gone[this.gone.length - 1].step
  }

  /**
   * The agent says it is at this step now, whichever it was at before: whether that is
   * another than it was at.
   */
  say(step: MakingStep, at = Date.now()): boolean {
    this.told = true
    if (step === this.step) return false
    this.gone.push({ step, at })
    return true
  }

  /** Whether it is at another step than it was, by how far a new build of it got. */
  look(): boolean {
    const built = lastBuilt(this.root, this.id)
    if (!built || built.at === this.last) return false
    this.last = built.at
    this.builds += 1
    this.made = built.made
    if (this.told || !built.made.step) return false
    const next = AFTER[built.made.step]
    // (a build that got further than the step after the one it is at skips to it)
    if (MAKING_STEPS.indexOf(next) <= MAKING_STEPS.indexOf(this.step))
      return false
    this.gone.push({ step: next, at: built.at })
    return true
  }
}
