import { describe, expect, it } from "vitest"

import type { BoardSummary } from "./api"
import {
  boardAsks,
  boardIdOf,
  discardsTo,
  firmwareHeight,
  firmwareLines,
  firmwareTag,
  flashChoices,
  CARD,
  LINE,
  LANE,
  laidOut,
  linkProblem,
  nodeId,
  readLinks,
  relinked,
  routes,
  type MapFirmware,
  type MapProject,
} from "./map-format"

const link = {
  project: "Mic",
  id: "mic",
  via: "wire" as const,
  why: "6-pin FFC into J3: I2S audio and 3.3 V",
  here: "main",
  there: "mic",
}

describe("linkProblem", () => {
  it("has a link say how two connect, in what is read at a glance", () => {
    expect(linkProblem(link.why)).toBeNull()
    expect(linkProblem("  ")).toBeTruthy()
    expect(linkProblem("word ".repeat(15))).toMatch(/14 words/)
    expect(linkProblem("x".repeat(81))).toMatch(/80 characters/)
  })
})

describe("readLinks", () => {
  it("reads each link, leaving out one that does not read or says too much", () => {
    expect(
      readLinks({
        links: [
          link,
          { project: "Base", why: "Sits in it" },
          { project: "Lid" },
          { ...link, why: "word ".repeat(20) },
          "nonsense",
        ],
      })
    ).toEqual([
      link,
      {
        project: "Base",
        id: null,
        via: null,
        why: "Sits in it",
        here: null,
        there: null,
      },
    ])
    expect(readLinks(null)).toEqual([])
    // within the project, it is between two of its boards
    expect(
      readLinks({
        links: [
          { via: "wire", why: "Cable", here: "main", there: "led" },
          { via: "wire", why: "Cable", here: "main" },
          { via: "smoke", why: "Cable", here: "main", there: "main" },
        ],
      })
    ).toEqual([
      {
        project: null,
        id: null,
        via: "wire",
        why: "Cable",
        here: "main",
        there: "led",
      },
    ])
  })
})

describe("relinked", () => {
  it("puts a link in place of one of the same two things", () => {
    const written = { links: [link, { ...link, here: "led", there: null }] }
    const next = relinked(written, { ...link, why: "Ribbon to J3" }, "put")
    expect(next.links.map((one) => [one.here, one.why])).toEqual([
      ["led", link.why],
      ["main", "Ribbon to J3"],
    ])
  })

  it("takes back one link, or all of a project's where no board is named", () => {
    const written = { links: [link, { ...link, here: "led", there: null }] }
    expect(relinked(written, link, "taken").links).toHaveLength(1)
    expect(
      relinked(written, { ...link, here: null, there: null }, "taken").links
    ).toEqual([])
  })
})

describe("boardIdOf", () => {
  it("is the board a firmware's settings name, by what it is known by", () => {
    expect(boardIdOf("pcb/main.circuit.tsx")).toBe("main")
    expect(boardIdOf("elsewhere/main.circuit.tsx")).toBeNull()
    expect(boardIdOf(undefined)).toBeNull()
  })
})

const board = (id: string): BoardSummary => ({
  id,
  name: id,
  finished: true,
  revision: null,
  built: 1,
  size: null,
  layers: 2,
  model: false,
  step: false,
  gerbers: false,
  outdated: false,
  unsourced: [],
  building: null,
  preview: null,
  trouble: null,
})
const firmware = (name: string, on: string | null): MapFirmware => ({
  name,
  version: "1.0.0",
  released: true,
  now: "1.0.0",
  releases: ["1.0.0"],
  board: on,
  chip: "U1",
  builtFor: null,
  build: null,
  flashed: null,
  undecided: 0,
  trouble: null,
})
const project = (id: string, given: Partial<MapProject> = {}): MapProject => ({
  id,
  name: id,
  version: null,
  here: false,
  model: id,
  boards: [],
  firmware: [],
  links: [],
  ...given,
})

describe("laidOut", () => {
  it("lays a project out as its model, its boards beside it, and each board's firmware beside that", () => {
    const { nodes, edges, lanes } = laidOut({
      group: null,
      projects: [
        project("speaker", {
          here: true,
          boards: [board("main"), board("led")],
          firmware: [firmware("main", "main"), firmware("tool", null)],
        }),
      ],
    })
    const at = (id: string) => nodes.find((node) => node.id === id)!
    const model = at(nodeId("speaker", "model"))
    const main = at(nodeId("speaker", "board", "main"))
    const runs = at(nodeId("speaker", "firmware", "main"))
    expect(main.x).toBeGreaterThan(model.x)
    expect(runs.x).toBeGreaterThan(main.x)
    expect(runs.y).toBe(main.y - (runs.height - main.height) / 2)
    // one with no board stands under the boards, and runs on the thing itself
    const loose = at(nodeId("speaker", "firmware", "tool"))
    expect(loose.y).toBeGreaterThan(at(nodeId("speaker", "board", "led")).y)
    expect(edges.map((edge) => [edge.kind, edge.from, edge.to])).toEqual([
      ["inside", model.id, main.id],
      ["runs", main.id, runs.id],
      ["inside", model.id, nodeId("speaker", "board", "led")],
      ["runs", model.id, loose.id],
    ])
    expect(lanes).toHaveLength(1)
    // all of it inside its frame
    for (const node of nodes) {
      expect(node.x + node.width).toBeLessThanOrEqual(
        lanes[0].x + lanes[0].width
      )
      expect(node.y).toBeGreaterThanOrEqual(lanes[0].y)
      expect(node.y + node.height).toBeLessThanOrEqual(
        lanes[0].y + lanes[0].height
      )
    }
    // and its name over it, in the map too
    expect(lanes[0].y).toBe(LANE.name)
  })

  it("puts the project it is opened in first, the ones it connects to next, and joins them once", () => {
    const { nodes, edges, lanes } = laidOut({
      group: "AI Speaker",
      projects: [
        project("stand"),
        project("mic", {
          boards: [board("mic")],
          links: [
            {
              to: "speaker",
              via: "bluetooth",
              why: "Into J3",
              here: "mic",
              there: "main",
            },
          ],
        }),
        project("speaker", {
          here: true,
          boards: [board("main"), board("led")],
          links: [
            {
              to: "mic",
              via: "bluetooth",
              why: "FFC into J3",
              here: "main",
              there: "mic",
            },
          ],
        }),
      ],
    })
    expect(lanes.map((lane) => lane.project)).toEqual([
      "speaker",
      "mic",
      "stand",
    ])
    const links = edges.filter((edge) => edge.kind === "link")
    expect(links).toEqual([
      expect.objectContaining({
        from: nodeId("speaker", "board", "main"),
        to: nodeId("mic", "board", "mic"),
        via: "bluetooth",
        why: "FFC into J3",
        within: false,
      }),
    ])
    // the board that connects down stands at the foot of its column
    const at = (id: string) => nodes.find((node) => node.id === id)!
    expect(at(nodeId("speaker", "board", "main")).y).toBeGreaterThan(
      at(nodeId("speaker", "board", "led")).y
    )
  })

  it("puts a second project it connects to over it, for neither line to cross the other's frame", () => {
    const { lanes } = laidOut({
      group: "AI Speaker",
      projects: [
        project("speaker", {
          here: true,
          links: [
            { to: "mic", via: "wifi", why: "Clips", here: null, there: null },
            {
              to: "clip",
              via: "fitted",
              why: "On the rod",
              here: null,
              there: null,
            },
          ],
        }),
        project("mic"),
        project("stand"),
        project("clip"),
      ],
    })
    expect(lanes.map((lane) => lane.project)).toEqual([
      "clip",
      "speaker",
      "mic",
      "stand",
    ])
  })

  it("joins model to model where a link names no board, or one that is not there", () => {
    const { edges } = laidOut({
      group: "AI Speaker",
      projects: [
        project("speaker", {
          here: true,
          links: [
            {
              to: "base",
              via: "fitted",
              why: "Sits in it",
              here: "gone",
              there: null,
            },
          ],
        }),
        project("base"),
      ],
    })
    expect(edges).toEqual([
      expect.objectContaining({
        kind: "link",
        from: nodeId("speaker", "model"),
        to: nodeId("base", "model"),
      }),
    ])
  })

  it("makes a board's card taller where it asks to be built, again or at all", () => {
    const changed = { ...board("main"), outdated: true }
    const { nodes } = laidOut({
      group: null,
      projects: [
        project("speaker", {
          here: true,
          boards: [changed, { ...board("led"), built: null }, board("mic")],
        }),
      ],
    })
    const height = (id: string) =>
      nodes.find((node) => node.id === nodeId("speaker", "board", id))!.height
    expect([height("main"), height("led"), height("mic")]).toEqual([
      CARD.height.board + CARD.asking,
      CARD.height.board + CARD.asking,
      CARD.height.board,
    ])
    expect(boardAsks(changed)).toBe("rebuild")
    expect(boardAsks({ ...changed, finished: false })).toBeNull()
  })

  it("joins two boards of a project wired together, standing them apart for the line", () => {
    const { nodes, edges } = laidOut({
      group: null,
      projects: [
        project("speaker", {
          here: true,
          boards: [board("led"), board("main")],
          links: [
            {
              to: "speaker",
              via: "wire",
              why: "4-pin cable to J5",
              here: "main",
              there: "led",
            },
          ],
        }),
      ],
    })
    const at = (id: string) => nodes.find((node) => node.id === id)!
    const led = at(nodeId("speaker", "board", "led"))
    const main = at(nodeId("speaker", "board", "main"))
    expect(main.y - (led.y + led.height)).toBe(CARD.joined)
    expect(edges.filter((edge) => edge.kind === "link")).toEqual([
      expect.objectContaining({
        from: main.id,
        to: led.id,
        via: "wire",
        within: true,
      }),
    ])
  })
})

describe("routes", () => {
  it("draws each line on its own, square with round corners, and a link's turn between frames", () => {
    const layout = laidOut({
      group: "AI Speaker",
      projects: [
        project("speaker", {
          here: true,
          boards: [board("led"), board("main")],
          links: [
            {
              to: "mic",
              via: "wifi",
              why: "Clips",
              here: "main",
              there: "mic",
            },
          ],
        }),
        project("mic", { boards: [board("mic")] }),
      ],
    })
    const drawn = routes(layout)
    const of = (from: string, to: string) =>
      drawn.find((one) => one.edge.from === from && one.edge.to === to)!
    const model = nodeId("speaker", "model")
    const toLed = of(model, nodeId("speaker", "board", "led"))
    const toMain = of(model, nodeId("speaker", "board", "main"))
    // the two leave the model's card apart, the one going up over the other
    expect(toLed.ends[0][1]).toBe(toMain.ends[0][1] - LINE.apart)
    expect(toLed.d).toMatch(/Q/)
    // the link turns in the room between the frames, over the mic's name
    const link = drawn.find((one) => one.edge.kind === "link")!
    const [speaker, mic] = layout.lanes
    expect(link.mid[1]).toBe(
      (speaker.y + speaker.height + mic.y - LANE.name) / 2
    )
  })
})

describe("firmwareLines", () => {
  it("says only what is worth knowing, and the card is as tall as that", () => {
    const none = firmware("main", "main")
    expect(firmwareLines(none, board("main"))).toEqual([])
    // a draft, with the release on the board: said as it is, not as behind
    const drafted = {
      ...none,
      version: "1.2.0",
      now: "1.2.1-dev+abc",
      build: { ok: true, version: "1.2.1-dev+abc" },
      flashed: { version: "1.2.0", at: "2026-11-28T10:00:00Z" },
    }
    expect(firmwareLines(drafted, board("main"))).toEqual(["flashed"])
    // the draft on the board, as it is now
    expect(
      firmwareLines(
        {
          ...drafted,
          flashed: { ...drafted.flashed, version: "1.2.1-dev+abc" },
        },
        board("main")
      )
    ).toEqual(["flashed"])
    // the draft on the board, and changed since
    expect(
      firmwareLines(
        {
          ...drafted,
          flashed: { ...drafted.flashed, version: "1.2.1-dev+aaa" },
        },
        board("main")
      )
    ).toEqual(["newer"])
    // a draft on the board, given up or released since: said as it is
    expect(
      firmwareLines(
        {
          ...drafted,
          now: "1.2.0",
          flashed: { ...drafted.flashed, version: "1.2.1-dev+aaa" },
        },
        board("main")
      )
    ).toEqual(["flashed"])
    expect(
      firmwareLines(
        { ...drafted, build: { ok: false, version: "1.2.1-dev+abd" } },
        board("main")
      )
    ).toEqual(["failed", "flashed"])
    expect(
      firmwareLines(
        { ...drafted, builtFor: "A", undecided: 2 },
        { ...board("main"), revision: "B" }
      )
    ).toEqual(["behind", "undecided"])
    expect([0, 1, 2].map(firmwareHeight)).toEqual([
      CARD.height.board,
      102,
      CARD.height.firmware,
    ])
  })
})

describe("a firmware's versions", () => {
  const released = {
    ...firmware("main", "main"),
    version: "1.1.0",
    now: "1.1.0",
    releases: ["1.1.0", "1.0.0", "0.0.1"],
  }
  const drafted = { ...released, now: "1.1.1-dev+3f2a9c1b" }
  const fresh = {
    ...released,
    version: "0.0.0",
    released: false,
    now: "0.0.1-dev+3f2a9c1b",
    releases: [],
  }

  it("are named by what the code is: a release, or the draft after it", () => {
    expect(firmwareTag(released)).toEqual({ text: "v1.1.0", draft: false })
    expect(firmwareTag(drafted)).toEqual({ text: "v1.1.1 draft", draft: true })
    // never released: a draft of the first
    expect(firmwareTag(fresh)).toEqual({ text: "v0.0.1 draft", draft: true })
    // unknown: the last release, or nothing
    expect(firmwareTag({ ...released, now: null })?.text).toBe("v1.1.0")
    expect(firmwareTag({ ...fresh, now: null })).toBeNull()
  })

  it("can each be written to a board: the draft first, then the releases, newest first", () => {
    expect(flashChoices(released)).toEqual([
      { version: "1.1.0", draft: false },
      { version: "1.0.0", draft: false },
      { version: "0.0.1", draft: false },
    ])
    expect(flashChoices(drafted)[0]).toEqual({ version: "1.1.1", draft: true })
    expect(flashChoices(drafted)).toHaveLength(4)
    expect(flashChoices(fresh)).toEqual([{ version: "0.0.1", draft: true }])
    expect(flashChoices({ ...fresh, now: null })).toEqual([])
  })

  it("have a draft given up only for a release to go back to", () => {
    expect(discardsTo(drafted)).toBe("1.1.0")
    expect(discardsTo(released)).toBeNull()
    expect(discardsTo(fresh)).toBeNull()
  })
})
