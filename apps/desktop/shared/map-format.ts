// The project map: the parts of a thing at the highest level, and how they hang together.
// A project's model, the circuit boards that go in it, the firmware that runs on each,
// and the other projects of its group, each with its own, joined where they connect:
// the mic's board to the speaker's, with what joins them (a wire, Bluetooth) and a few
// words of how. A project's own boards are joined likewise, where they are wired together.
//
// How things connect is written down by the agent, in the folder of the project it is at
// work on (LINKS_FILE), as it never writes in another's. So it goes with that project's
// version: Speaker's Version 6 says how it connects to the mic, and its Version 5 may say
// otherwise.
import type { BoardSummary } from "./api"
import {
  chipSaid,
  firmwareKey,
  seenBy,
  type Connection,
} from "./devices-format"
import type { BenchTest } from "./bench-format"
import { draftOf } from "./firmware-format"

/** Where a project says how its boards connect, and how it connects to the other projects of its group. */
export const LINKS_FILE = "enclose.links.json"

/**
 * What joins two things, drawn as its symbol in the middle of the line between them: a
 * wire or cable, Bluetooth, Wi-Fi, another radio (LoRa, Zigbee, ESP-NOW), USB, or one
 * fitted into or onto the other with nothing electrical between them.
 */
export const VIAS = [
  "wire",
  "bluetooth",
  "wifi",
  "radio",
  "usb",
  "fitted",
] as const
export type Via = (typeof VIAS)[number]

/** How much a link may say: a glance, not a paragraph. */
export const LINK_LIMITS = { why: 80, words: 14 } as const

/**
 * How this project connects to another of its group: which, by its name as it was when
 * written (and by its id, where the app wrote it); or, where `project` is null, how two
 * of its own boards do. What joins them, how in a few words, and the boards at either
 * end, by what each is known by, where it is board to board (both, within the project).
 */
export type ProjectLink = {
  project: string | null
  id: string | null
  via: Via | null
  why: string
  here: string | null
  there: string | null
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim()
    ? value.trim().replace(/\s+/g, " ")
    : null

/** What is wrong with what a link says, in a line; null where nothing is. */
export function linkProblem(why: string): string | null {
  const said = why.trim().replace(/\s+/g, " ")
  if (!said) return "Say how the two connect."
  if (said.length > LINK_LIMITS.why)
    return `Say it in ${LINK_LIMITS.why} characters or fewer: it is read at a glance, on a line between the two.`
  if (said.split(" ").length > LINK_LIMITS.words)
    return `Say it in ${LINK_LIMITS.words} words or fewer: it is read at a glance, on a line between the two.`
  return null
}

/** The links a project's LINKS_FILE has, leaving out any that do not read. */
export function readLinks(written: unknown): ProjectLink[] {
  if (!isObject(written) || !Array.isArray(written.links)) return []
  return written.links.filter(isObject).flatMap((one): ProjectLink[] => {
    const project = text(one.project)
    const why = text(one.why)
    const here = text(one.here)
    const there = text(one.there)
    if (!why || linkProblem(why)) return []
    // (within the project, it is between two boards of it)
    if (!project && (!here || !there || here === there)) return []
    const via = VIAS.find((way) => way === one.via) ?? null
    return [{ project, id: text(one.id), via, why, here, there }]
  })
}

/** Whether two links are of the same two things: one is then in place of the other. */
const same = (a: ProjectLink, b: ProjectLink) =>
  a.project === null || b.project === null
    ? // (two boards of the project are the same two, whichever is named first)
      a.project === b.project &&
      [a.here, a.there].sort().join() === [b.here, b.there].sort().join()
    : (a.id && b.id ? a.id === b.id : a.project === b.project) &&
      a.here === b.here &&
      a.there === b.there

/**
 * A project's LINKS_FILE with a link put in, in place of one of the same two things; or
 * taken out: every link to that project, where the one given names no board.
 */
export function relinked(
  written: unknown,
  link: ProjectLink,
  how: "put" | "taken"
): { links: ProjectLink[] } {
  const had = readLinks(written)
  const of = (one: ProjectLink) =>
    link.id && one.id ? one.id === link.id : one.project === link.project
  const kept =
    how === "taken" && link.here === null && link.there === null
      ? had.filter((one) => !of(one))
      : had.filter((one) => !same(one, link))
  return { links: how === "put" ? [...kept, link] : kept }
}

/** A firmware on the map. */
export type MapFirmware = {
  name: string
  /** its tests for the board, as its bench/ has them (see shared/bench-format.ts) */
  bench: BenchTest[]
  /** its latest release, which "0.0.0" is where it has had none */
  version: string
  released: boolean
  /** the board in its project it runs on, by what that is known by; null for none */
  board: string | null
  /** the chip on it, by its name there (U1) */
  chip: string | null
  /** and by its part number, as the board's design names it, once that is built */
  part: string | null
  /** the board's revision it was last built for, where the board has one */
  builtFor: string | null
  /**
   * what its code is as it is now: a release's version, or a draft of the next
   * ("1.0.1-dev+3f2a9c1b"); null where that is not known
   */
  now: string | null
  /** the versions released, newest first */
  releases: string[]
  /**
   * Which release each was made of, by the first letters of the hash of the code it was
   * built from ({ "3f2a9c1b": "1.0.0" }): what a draft that names the same code
   * ("1.0.1-dev+3f2a9c1b", as a board written before the release says it runs) is, in
   * all but name.
   */
  built: Record<string, string>
  /** its last build: whether it worked, and what it was called */
  build: { ok: boolean; version: string } | null
  /** what was last written to a board, and when (ISO): what the board runs */
  flashed: { version: string; at: string } | null
  /** the release last written to a board, and when */
  flashedRelease: { version: string; at: string } | null
  /** its draft, as it was when it was last written to a board, and when */
  flashedDraft: { version: string; at: string } | null
  /** when it was last worked on (ms): its code written, or the app's script at it */
  touched: number | null
  /** when its tests were last written (ms), a file of its bench/ or one gone from it */
  benchTouched: number | null
  /**
   * each time it was written to a board, oldest first: the port the board was on, what
   * it is known by on USB where it can be told from another like it (see `usbKey` in
   * shared/devices-format.ts), what was written and when (ISO)
   */
  boards: { usb: string | null; port: string; at: string; version: string }[]
  /** the flags of the board that are yet to be decided */
  undecided: number
  trouble: string | null
}

/** A project of the group, as the map has it. */
export type MapProject = {
  id: string
  name: string
  /** the version of it the folder holds, short ("V6" for Version 6); null for none */
  version: string | null
  /** the project the map was opened in */
  here: boolean
  /** what its model is called; null where it has none yet */
  model: string | null
  /** its circuit boards, as the list of them has them (see electron/boards.ts) */
  boards: BoardSummary[]
  firmware: MapFirmware[]
  /** how it connects to the others, by their ids: and its boards to each other, to its own */
  links: (Omit<ProjectLink, "project" | "id"> & { to: string })[]
  /**
   * The boards the user said are none of this project's, by `ignoreKey`: never shown
   * beside its firmware, where nothing says they run it.
   */
  ignored: string[]
}

/** The map of a project's group: what the group is called, and its projects. */
export type ProjectMap = { group: string | null; projects: MapProject[] }

/** The board a firmware's settings name, by what it is known by: pcb/main.circuit.tsx is main. */
export function boardIdOf(file: unknown): string | null {
  if (typeof file !== "string") return null
  return /^pcb\/([a-z0-9][a-z0-9-]*)\.circuit\.tsx$/.exec(file)?.[1] ?? null
}

/**
 * The kinds of card on the map. A firmware's is its release, as it was kept; its draft,
 * what has been changed since, is a card of its own beside it (and the only one, of a
 * firmware not released yet). And beside a firmware's cards, the board plugged into this
 * computer that it would be written to, where one is (`device`): its own, or one the app
 * does not know.
 */
export type MapNodeKind =
  "model" | "board" | "firmware" | "draft" | "device" | "bench"

/** A card as it is laid out on the map, where it stands, in the map's own pixels. */
export type MapNode = {
  id: string
  kind: MapNodeKind
  project: string
  x: number
  y: number
  width: number
  height: number
}

/**
 * A line between two cards: a board in a model, a firmware on a board, a firmware's
 * draft after its release, a firmware and the board plugged in (from the row of its card
 * that says so), or two things connected, with what joins them and how: two
 * projects, or two boards of one (`within`).
 */
export type MapEdge = {
  id: string
  from: string
  to: string
  kind: "inside" | "runs" | "draft" | "link" | "plugged" | "bench"
  via: Via | null
  why: string | null
  within: boolean
}

export type MapLayout = {
  nodes: MapNode[]
  edges: MapEdge[]
  /** all of it, to be fitted into the view */
  box: { x: number; y: number; width: number; height: number }
}

/**
 * How big the cards are, and how far apart. Each has a strip at its head that says what
 * kind it is (`head`). A model's and a board's have a picture over a name; a firmware's
 * has three rows (whether its board is plugged in, 44, its version, 54, and when it was
 * last written to a board, 44) over Flash (36, with 12 over and under it).
 */
export const CARD = {
  width: 228,
  head: 38,
  height: {
    model: 300,
    board: 300,
    firmware: 240,
    draft: 240,
    // (what it is, its serial number, its port, and a line of how it stands: 44 each;
    // and what its chip has, where that was read off it: see `deviceHeight`)
    device: 214,
    // (the tests listed down one side, and what a run says in a square beside them)
    bench: 38 + 320,
  } as Record<MapNodeKind, number>,
  /** across, from one column's cards to the next's */
  across: 96,
  /** down, from one card to the one under it */
  down: 24,
  /** and from a board to the one under it it is joined to, for the line between them */
  joined: 72,
  /** from one project's cards to the next's under them, for a line between to turn in */
  apart: 96,
  /**
   * what a board's card has more than one with its name alone (which has 24 under the
   * name), where it has a button under it: a line across the card 12 under the name,
   * then the button (36) with 12 over it and 12 under
   */
  asking: 48,
  /** or where it says how it stands under its name: unfinished, being built (20, 6 over) */
  saying: 20,
  /** how far down a firmware's card the middle of its first row is: whether it is plugged in */
  status: 60,
} as const

export const nodeId = (project: string, kind: MapNodeKind, name = "") =>
  kind === "model" ? `${project}:model` : `${project}:${kind}:${name}`

/**
 * What a board's card asks to be done, with a button under it: built again, where it has
 * changed since it was built, or built at all, where it never was; null where it is
 * ready, being built, or only roughed out.
 */
export function boardAsks(board: BoardSummary): "rebuild" | "build" | null {
  if (board.building || !board.finished) return null
  return board.built === null ? "build" : board.outdated ? "rebuild" : null
}

/**
 * What a firmware's card says, line by line, under its version and when it was last
 * written to a board: only what is worth knowing. First how it stands: its settings do
 * not read, it was built for a revision of its board before this one, or its last build
 * failed. Then a change to its board for the user to decide, or that its draft has been
 * changed since it was last written to a board.
 */
export type FirmwareLine =
  "trouble" | "behind" | "failed" | "undecided" | "newer"

export function firmwareLines(
  firmware: MapFirmware,
  board: BoardSummary | null
): FirmwareLine[] {
  const behind =
    !!board?.revision &&
    !!firmware.builtFor &&
    board.revision !== firmware.builtFor
  const first: FirmwareLine | null = firmware.trouble
    ? "trouble"
    : behind
      ? "behind"
      : firmware.build && !firmware.build.ok
        ? "failed"
        : null
  const newer =
    !!firmware.flashedDraft &&
    !!firmware.now &&
    firmware.flashedDraft.version !== firmware.now
  const second: FirmwareLine | null =
    firmware.undecided > 0 ? "undecided" : newer ? "newer" : null
  return [first, second].filter((one): one is FirmwareLine => one !== null)
}

/** One of a firmware's cards: which, and what it says under its rows. */
export type FirmwareCard = { kind: "firmware" | "draft"; lines: FirmwareLine[] }

/**
 * The cards a firmware has: its release, and beside it its draft, where it has been
 * changed since; its draft alone, where it has never been released. What is worth
 * knowing of it is of its code as it is now, so it is said on the draft, where there is
 * one. A firmware nothing is known of has the one card.
 */
export function firmwareCards(
  firmware: MapFirmware,
  board: BoardSummary | null
): FirmwareCard[] {
  const lines = firmwareLines(firmware, board)
  const draft = firmware.now !== null && draftOf(firmware.now) !== null
  if (!draft) return [{ kind: "firmware", lines }]
  return firmware.released
    ? [
        { kind: "firmware", lines: [] },
        { kind: "draft", lines },
      ]
    : [{ kind: "draft", lines }]
}

/**
 * The version a firmware's card names it by: what its code is now, a release ("1.0.0")
 * or the draft after it (1.0.1, a draft), which is all a firmware never released has.
 * Null where nothing is known of it.
 */
export function firmwareTag(
  firmware: MapFirmware
): { version: string; draft: boolean } | null {
  if (firmware.now) {
    const draft = draftOf(firmware.now)
    return { version: draft ?? firmware.now, draft: draft !== null }
  }
  return firmware.released ? { version: firmware.version, draft: false } : null
}

/**
 * The firmware an agent at work in a project is at, by name: those worked on (`touched`)
 * since its turn began (`began`, ms: null where no turn is under way), for as long as
 * the turn goes on. (An agent goes quiet for minutes at a time, thinking or building,
 * and is still at it.)
 */
export function firmwareAtWork(
  firmware: readonly MapFirmware[],
  began: number | null
): string[] {
  if (began === null) return []
  return firmware
    .filter((one) => one.touched !== null && one.touched >= began)
    .map((one) => one.name)
}

/** One version of a firmware that can be written to a board. */
export type FlashChoice = { version: string; draft: boolean }

/**
 * What of a firmware can be written to a board, the first what Flash writes unless
 * another is chosen: its draft, where it has one, then its releases, newest first.
 */
export function flashChoices(firmware: MapFirmware): FlashChoice[] {
  const draft = firmware.now ? draftOf(firmware.now) : null
  return [
    ...(draft ? [{ version: draft, draft: true }] : []),
    ...firmware.releases.map((version) => ({ version, draft: false })),
  ]
}

/**
 * The release a firmware's draft would be given up for: its last, where it has a draft
 * and a release to go back to; null otherwise.
 */
export const discardsTo = (firmware: MapFirmware): string | null =>
  firmware.now && draftOf(firmware.now) !== null && firmware.released
    ? firmware.version
    : null

/**
 * How tall the card of the board plugged in is: taller by a row where its chip was read,
 * for what that has.
 */
export function deviceHeight(connection: Connection | undefined): number {
  const chip = connection ? seenBy(connection).at(0)?.chip : null
  return CARD.height.device + (chip && chipSaid(chip).has !== null ? 44 : 0)
}

/**
 * How tall a firmware's card is: taller by what it says (a line of 20 each, 4 between,
 * and 12 over and under them).
 */
export const firmwareHeight = (lines: number) =>
  CARD.height.firmware + (lines > 0 ? 24 + lines * 20 + (lines - 1) * 4 : 0)

/**
 * What a board's card says under its name: that it is only roughed out, or being built;
 * nothing where it is neither.
 */
export function boardSays(
  board: BoardSummary
): "unfinished" | "building" | null {
  return !board.finished ? "unfinished" : board.building ? "building" : null
}

/**
 * How tall a board's card is: taller where it has a button under its name, or says how
 * it stands there.
 */
export const boardHeight = (board: BoardSummary) =>
  CARD.height.board +
  (boardAsks(board) ? CARD.asking : boardSays(board) ? CARD.saying : 0)

/**
 * The projects in the order they are laid out, top to bottom: those the one the map is
 * opened in connects to on either side of it, the first under it, the next over it, and
 * so on, for each line to go straight to the project beside it, through none between; and
 * under them the rest, as listed.
 */
function ordered(projects: MapProject[]): MapProject[] {
  const here = projects.find((one) => one.here) ?? projects[0]
  if (!here) return []
  const near = [
    ...new Set([
      ...here.links.map((link) => link.to),
      ...projects
        .filter((one) => one.links.some((link) => link.to === here.id))
        .map((one) => one.id),
    ]),
  ].flatMap((id) => {
    const one = projects.find((project) => project.id === id)
    return one && one !== here ? [one] : []
  })
  const under = near.filter((_, at) => at % 2 === 0)
  const over = near.filter((_, at) => at % 2 === 1).reverse()
  return [
    ...over,
    here,
    ...under,
    ...projects.filter((one) => one !== here && !near.includes(one)),
  ]
}

/**
 * The Test card beside a board plugged in, where its firmware has tests: the tests listed in a
 * column (`list`) beside the square of what a run says (`said`).
 */
export const BENCH = { list: 200, said: 320 } as const
/** How wide it is. */
export const BENCH_WIDTH = BENCH.list + BENCH.said

/**
 * Where everything goes. Each project's cards are together, one project under another:
 * its model on the left, its boards in a column beside it, and each firmware beside the
 * board it runs on (one with no board, under them). A project with nothing yet has its
 * model's card, saying so. Projects connect card to card: board to board, where the link
 * names them, and otherwise model to model.
 */
export function laidOut(
  map: ProjectMap,
  plugged?: ReadonlyMap<string, Connection>
): MapLayout {
  const nodes: MapNode[] = []
  const edges: MapEdge[] = []
  const column = (at: number) => at * (CARD.width + CARD.across)
  const order = ordered(map.projects)
  const lane = new Map(order.map((project, at) => [project.id, at]))
  /**
   * Which way a board's links go: up, to a project laid out above, or down. A board
   * linked up stands at the top of its column, and one linked down at the foot, for the
   * line to leave on the side the other project is, past no other card.
   */
  const way = (project: MapProject, board: string) => {
    const at = lane.get(project.id) ?? 0
    const others = [
      ...project.links
        .filter((link) => link.here === board)
        .map((link) => lane.get(link.to)),
      ...order
        .filter((other) =>
          other.links.some(
            (link) => link.to === project.id && link.there === board
          )
        )
        .map((other) => lane.get(other.id)),
    ].filter((one): one is number => one !== undefined)
    return others.some((one) => one < at)
      ? -1
      : others.some((one) => one > at)
        ? 1
        : 0
  }
  /**
   * The board plugged in that a firmware has a card of beside its own, where it has.
   * Not one that is still being asked what it is, unless its chip is known already to
   * be this firmware's board's: until then it could be any firmware's, and its card
   * would come beside each of them only to go from all but one.
   */
  const device = (project: MapProject, firmware: MapFirmware) => {
    const connection = plugged?.get(firmwareKey(project.id, firmware.name))
    if (!connection || seenBy(connection).length === 0) return null
    return connection.state === "checking" && !connection.fits
      ? null
      : connection
  }
  /**
   * How tall a firmware's cards are, side by side: with room under the last of them for
   * the card of the board plugged in, which stands level with it, where that is the
   * taller. And cards one under another, together.
   */
  const tall = (
    project: MapProject,
    firmware: MapFirmware,
    board: BoardSummary | null
  ) => {
    const heights = firmwareCards(firmware, board).map((card) =>
      firmwareHeight(card.lines.length)
    )
    const beside = device(project, firmware)
    // (and its Test card beside that, where the firmware has tests for the board)
    const tested = beside && firmware.bench.length > 0
    return Math.max(
      ...heights,
      beside ? 2 * deviceHeight(beside) - (heights.at(-1) ?? 0) : 0,
      tested ? 2 * CARD.height.bench - (heights.at(-1) ?? 0) : 0
    )
  }
  const stacked = (heights: number[]) =>
    heights.reduce((sum, one) => sum + one + CARD.down, 0) - CARD.down
  let top = 0
  for (const project of order) {
    const inLane: MapNode[] = []
    const place = (
      kind: MapNodeKind,
      name: string,
      at: number,
      y: number,
      height = CARD.height[kind],
      width: number = CARD.width
    ): MapNode => {
      const node: MapNode = {
        id: nodeId(project.id, kind, name),
        kind,
        project: project.id,
        x: column(at),
        y,
        width,
        height,
      }
      inLane.push(node)
      return node
    }
    const start = top
    /**
     * A firmware's cards stood side by side from a column on, each by the middle of the
     * room the taller has, and joined: what it runs on to the first, and its release to
     * its draft. How tall they are together.
     */
    const stand = (
      one: MapFirmware,
      board: BoardSummary | null,
      on: MapNode,
      at: number,
      y: number
    ) => {
      const room = tall(project, one, board)
      let before = on
      firmwareCards(one, board).forEach((card, index) => {
        const height = firmwareHeight(card.lines.length)
        const node = place(
          card.kind,
          one.name,
          at + index,
          y + Math.round((room - height) / 2),
          height
        )
        edges.push({
          id: `${before.id}>${node.id}`,
          from: before.id,
          to: node.id,
          kind: index === 0 ? "runs" : "draft",
          via: null,
          why: null,
          within: false,
        })
        before = node
      })
      // and beside the last of them, the board plugged in that it would be written to
      const connection = device(project, one)
      if (connection) {
        const card = place(
          "device",
          one.name,
          at + firmwareCards(one, board).length,
          before.y,
          deviceHeight(connection)
        )
        edges.push({
          id: `${before.id}>${card.id}`,
          from: before.id,
          to: card.id,
          kind: "plugged",
          via: "usb",
          why: null,
          within: false,
        })
        // and beside that, its tests for the board, where it has any
        if (one.bench.length > 0) {
          const bench = place(
            "bench",
            one.name,
            at + firmwareCards(one, board).length + 1,
            card.y,
            CARD.height.bench,
            BENCH_WIDTH
          )
          edges.push({
            id: `${card.id}>${bench.id}`,
            from: card.id,
            to: bench.id,
            kind: "bench",
            via: null,
            why: null,
            within: false,
          })
        }
      }
      return room
    }
    // the boards in a column, each as tall as it and the firmware beside it
    let y = start
    const boards = project.boards
      .map((board, at) => ({ board, at, way: way(project, board.id) }))
      .sort((a, b) => a.way - b.way || a.at - b.at)
      .map((one) => one.board)
    // two boards of it joined to each other stand further apart, for the line between
    const joined = (a: string, b: string) =>
      project.links.some(
        (link) =>
          link.to === project.id &&
          ((link.here === a && link.there === b) ||
            (link.here === b && link.there === a))
      )
    const rows = boards.map((board, at) => {
      if (at > 0)
        y += joined(boards[at - 1].id, board.id) ? CARD.joined : CARD.down
      const running = project.firmware.filter((one) => one.board === board.id)
      const height = Math.max(
        boardHeight(board),
        stacked(running.map((one) => tall(project, one, board)))
      )
      const row = { board, running, y, height }
      y += height
      return row
    })
    const loose = project.firmware.filter(
      (one) => !project.boards.some((board) => board.id === one.board)
    )
    const looseAt = rows.length > 0 ? y + CARD.down : y
    const looseHeight = stacked(loose.map((one) => tall(project, one, null)))
    const bottom = Math.max(
      start + CARD.height.model,
      loose.length > 0 ? looseAt + looseHeight : y
    )
    // the model by the middle of all that stands beside it
    const model = place(
      "model",
      "",
      0,
      Math.round((start + bottom) / 2 - CARD.height.model / 2)
    )
    for (const row of rows) {
      const board = place(
        "board",
        row.board.id,
        1,
        row.y + Math.round((row.height - boardHeight(row.board)) / 2),
        boardHeight(row.board)
      )
      edges.push({
        id: `${model.id}>${board.id}`,
        from: model.id,
        to: board.id,
        kind: "inside",
        via: null,
        why: null,
        within: false,
      })
      // (its firmware by the middle of it, for the line between to go straight)
      let below =
        row.y +
        Math.round(
          (row.height -
            stacked(row.running.map((one) => tall(project, one, row.board)))) /
            2
        )
      row.running.forEach((one) => {
        below += stand(one, row.board, board, 2, below) + CARD.down
      })
    }
    let below = looseAt
    loose.forEach((one) => {
      // (with no board, it stands where one would, and runs on the thing itself)
      below +=
        stand(one, null, model, rows.length > 0 ? 2 : 1, below) + CARD.down
    })
    nodes.push(...inLane)
    top = bottom + CARD.apart
  }
  // the projects connected, each pair once: as the one nearer the top says, where both do
  const there = new Set(nodes.map((node) => node.id))
  const joined = new Set<string>()
  for (const project of order)
    for (const link of project.links) {
      const pair = [project.id, link.to].sort().join("+")
      const end = (of: string, board: string | null) => {
        const id = board ? nodeId(of, "board", board) : nodeId(of, "model")
        return there.has(id) ? id : nodeId(of, "model")
      }
      const from = end(project.id, link.here)
      const to = end(link.to, link.there)
      const key = `${pair}:${[from, to].sort().join("+")}`
      if (!there.has(to) || joined.has(key)) continue
      joined.add(key)
      edges.push({
        id: key,
        from,
        to,
        kind: "link",
        via: link.via,
        why: link.why,
        within: project.id === link.to,
      })
    }
  const width = Math.max(0, ...nodes.map((node) => node.x + node.width))
  const height = Math.max(0, ...nodes.map((node) => node.y + node.height))
  return { nodes, edges, box: { x: 0, y: 0, width, height } }
}

/** How lines are drawn: how far apart two leave one side of a card, and how round they turn. */
export const LINE = { apart: 12, bend: 10 } as const

/** A line as it is drawn: its path, its two ends, and the middle a link's symbol is on. */
export type Route = {
  edge: MapEdge
  d: string
  ends: [[number, number], [number, number]]
  mid: [number, number]
}

/**
 * The lines between the cards, each its own: square, turning on round corners, and each
 * leaving or coming into its card at a place of its own on that side, side by side in
 * the order of where they go, where a card has more than one there. What a project has in
 * it goes across, from the right of one card to the left of the next; a link goes down,
 * from the foot of the card over to the top of the one under, turning in the middle of
 * the room between them, and its symbol is in the middle of that turn.
 */
export function routes(layout: MapLayout): Route[] {
  const nodes = new Map(layout.nodes.map((node) => [node.id, node]))
  type Side = "right" | "left" | "bottom" | "top"
  const laid = layout.edges.flatMap((edge) => {
    const a = nodes.get(edge.from)
    const b = nodes.get(edge.to)
    if (!a || !b) return []
    if (edge.kind !== "link")
      return [{ edge, from: a, to: b, sides: ["right", "left"] as Side[] }]
    const [from, to] = a.y <= b.y ? [a, b] : [b, a]
    return [{ edge, from, to, sides: ["bottom", "top"] as Side[] }]
  })
  // where on its side each end is: those on one side spread by where they go
  const at = new Map<string, number>()
  const middleOf = (node: MapNode, side: Side) =>
    side === "right" || side === "left"
      ? node.y + node.height / 2
      : node.x + node.width / 2
  const ports = new Map<string, { key: string; toward: number }[]>()
  for (const { edge, from, to, sides } of laid) {
    if (edge.kind === "plugged" || edge.kind === "bench") continue
    for (const [node, side, other] of [
      [from, sides[0], to],
      [to, sides[1], from],
    ] as const) {
      const port = `${node.id}\n${side}`
      const list = ports.get(port) ?? []
      list.push({
        key: `${edge.id}\n${node.id}`,
        toward: middleOf(other, side),
      })
      ports.set(port, list)
    }
  }
  for (const list of ports.values()) {
    list.sort((p, q) => p.toward - q.toward)
    list.forEach((one, index) =>
      at.set(one.key, (index - (list.length - 1) / 2) * LINE.apart)
    )
  }
  const end = (edge: MapEdge, node: MapNode, side: Side): [number, number] => {
    // (to a board plugged in: straight across from the row that says so, on both cards)
    if (edge.kind === "plugged" || edge.kind === "bench")
      return [
        side === "right" ? node.x + node.width : node.x,
        node.y + CARD.status,
      ]
    const off = at.get(`${edge.id}\n${node.id}`) ?? 0
    if (side === "right")
      return [node.x + node.width, node.y + node.height / 2 + off]
    if (side === "left") return [node.x, node.y + node.height / 2 + off]
    if (side === "bottom")
      return [node.x + node.width / 2 + off, node.y + node.height]
    return [node.x + node.width / 2 + off, node.y]
  }
  return laid.map(({ edge, from, to, sides }) => {
    const [x0, y0] = end(edge, from, sides[0])
    const [x1, y1] = end(edge, to, sides[1])
    if (sides[0] === "right") {
      const turn = (x0 + x1) / 2
      const r = Math.min(LINE.bend, Math.abs(y1 - y0) / 2, (x1 - x0) / 2)
      const s = Math.sign(y1 - y0)
      const d =
        Math.abs(y1 - y0) < 0.5
          ? `M${x0} ${y0}H${x1}`
          : `M${x0} ${y0}H${turn - r}Q${turn} ${y0} ${turn} ${y0 + s * r}V${y1 - s * r}Q${turn} ${y1} ${turn + r} ${y1}H${x1}`
      return {
        edge,
        d,
        ends: [
          [x0, y0],
          [x1, y1],
        ],
        mid: [turn, (y0 + y1) / 2],
      }
    }
    const turn = (y0 + y1) / 2
    const r = Math.min(LINE.bend, Math.abs(x1 - x0) / 2, turn - y0, y1 - turn)
    const s = Math.sign(x1 - x0)
    const d =
      Math.abs(x1 - x0) < 0.5
        ? `M${x0} ${y0}V${y1}`
        : `M${x0} ${y0}V${turn - r}Q${x0} ${turn} ${x0 + s * r} ${turn}H${x1 - s * r}Q${x1} ${turn} ${x1} ${turn + r}V${y1}`
    return {
      edge,
      d,
      ends: [
        [x0, y0],
        [x1, y1],
      ],
      mid: [(x0 + x1) / 2, turn],
    }
  })
}
