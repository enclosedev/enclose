import { describe, expect, it } from "vitest"

import type { BoardSummary } from "./api"
import { firmwareKey, type Connection } from "./devices-format"
import {
  boardAsks,
  boardHeight,
  boardIdOf,
  boardSays,
  discardsTo,
  firmwareAtWork,
  firmwareCards,
  firmwareHeight,
  firmwareLines,
  firmwareTag,
  flashChoices,
  BENCH_WIDTH,
  CARD,
  LINE,
  laidOut,
  linkProblem,
  nodeId,
  readLinks,
  relinked,
  routes,
  type MapFirmware,
  type MapProject,
} from "./map-format"
import { readTest } from "./bench-format"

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
  cost: null,
})
const firmware = (name: string, on: string | null): MapFirmware => ({
  name,
  bench: [],
  version: "1.0.0",
  released: true,
  now: "1.0.0",
  releases: ["1.0.0"],
  built: {},
  board: on,
  chip: "U1",
  part: null,
  builtFor: null,
  build: null,
  flashed: null,
  flashedRelease: null,
  flashedDraft: null,
  touched: null,
  benchTouched: null,
  boards: [],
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
  ignored: [],
  ...given,
})

/** The projects of a map as they stand, from the top down: by where each one's model is. */
const downward = (nodes: { kind: string; project: string; y: number }[]) =>
  nodes
    .filter((node) => node.kind === "model")
    .sort((a, b) => a.y - b.y)
    .map((node) => node.project)

describe("laidOut", () => {
  it("lays a project out as its model, its boards beside it, and each board's firmware beside that", () => {
    const { nodes, edges, box } = laidOut({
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
    // by the middle of its board, for the line between them to go straight
    expect(runs.y + runs.height / 2).toBe(main.y + main.height / 2)
    // one with no board stands under the boards, and runs on the thing itself
    const loose = at(nodeId("speaker", "firmware", "tool"))
    expect(loose.y).toBeGreaterThan(at(nodeId("speaker", "board", "led")).y)
    expect(edges.map((edge) => [edge.kind, edge.from, edge.to])).toEqual([
      ["inside", model.id, main.id],
      ["runs", main.id, runs.id],
      ["inside", model.id, nodeId("speaker", "board", "led")],
      ["runs", model.id, loose.id],
    ])
    // all of it in the map, from its corner, with no frame round it
    expect(Math.min(...nodes.map((node) => node.x))).toBe(0)
    expect(Math.min(...nodes.map((node) => node.y))).toBe(0)
    for (const node of nodes) {
      expect(node.x + node.width).toBeLessThanOrEqual(box.width)
      expect(node.y + node.height).toBeLessThanOrEqual(box.height)
    }
  })

  it("stands a firmware's draft beside its release, joined to it, and alone where it has none", () => {
    const drafted = { ...firmware("main", "main"), now: "1.0.1-dev+abc" }
    const fresh = {
      ...firmware("tool", "led"),
      version: "0.0.0",
      released: false,
      now: "0.0.1-dev+abc",
      releases: [],
    }
    const { nodes, edges } = laidOut({
      group: null,
      projects: [
        project("speaker", {
          here: true,
          boards: [board("main"), board("led")],
          firmware: [drafted, fresh],
        }),
      ],
    })
    const at = (id: string) => nodes.find((node) => node.id === id)!
    const release = at(nodeId("speaker", "firmware", "main"))
    const draft = at(nodeId("speaker", "draft", "main"))
    expect(draft.x).toBe(release.x + CARD.width + CARD.across)
    expect(draft.y).toBe(release.y)
    // one never released has its draft alone, where its release would be
    expect(nodes.map((node) => node.id)).not.toContain(
      nodeId("speaker", "firmware", "tool")
    )
    expect(at(nodeId("speaker", "draft", "tool")).x).toBe(release.x)
    expect(
      edges
        .filter((edge) => edge.kind !== "inside")
        .map((edge) => [edge.kind, edge.from, edge.to])
    ).toEqual([
      ["runs", nodeId("speaker", "board", "main"), release.id],
      ["draft", release.id, draft.id],
      [
        "runs",
        nodeId("speaker", "board", "led"),
        nodeId("speaker", "draft", "tool"),
      ],
    ])
  })

  it("stands the board plugged in beside a firmware's last card, joined straight to the row that says so", () => {
    const drafted = { ...firmware("main", "main"), now: "1.0.1-dev+abc" }
    const map = {
      group: null,
      projects: [
        project("speaker", {
          here: true,
          boards: [board("main")],
          firmware: [drafted, firmware("tool", null)],
        }),
      ],
    }
    const seen = {
      port: "/dev/cu.usbmodem1101",
      vid: 0x303a,
      pid: 0x1001,
      serial: "AC:27:6E:D0:2B:A8",
      product: null,
      blank: true,
      chip: null,
      denied: false,
    }
    const layout = laidOut(
      map,
      new Map<string, Connection>([
        [
          firmwareKey("speaker", "main"),
          { state: "unknown", boards: [seen], fits: false },
        ],
        [firmwareKey("speaker", "tool"), { state: "none" }],
      ])
    )
    const at = (id: string) => layout.nodes.find((node) => node.id === id)!
    const draft = at(nodeId("speaker", "draft", "main"))
    const device = at(nodeId("speaker", "device", "main"))
    expect(device.x).toBe(draft.x + CARD.width + CARD.across)
    expect(device.y).toBe(draft.y)
    expect(device.x + device.width).toBe(layout.box.width)
    // none beside a firmware no board is plugged in for
    expect(layout.nodes.map((node) => node.id)).not.toContain(
      nodeId("speaker", "device", "tool")
    )
    // nor of a board still being asked what it is, which could be any firmware's: but
    // one whose chip is known to be this board's keeps its card while it is asked again
    const asking = (fits: boolean) =>
      laidOut(
        map,
        new Map<string, Connection>([
          [
            firmwareKey("speaker", "main"),
            { state: "checking", boards: [seen], fits },
          ],
        ])
      ).nodes.map((node) => node.id)
    expect(asking(false)).not.toContain(nodeId("speaker", "device", "main"))
    expect(asking(true)).toContain(nodeId("speaker", "device", "main"))
    const line = routes(layout).find((one) => one.edge.kind === "plugged")!
    expect(line.edge).toMatchObject({
      from: draft.id,
      to: device.id,
      via: "usb",
    })
    expect(line.ends).toEqual([
      [draft.x + draft.width, draft.y + CARD.status],
      [device.x, draft.y + CARD.status],
    ])
    // and the line its draft is joined to its release by stays by the middle of each
    const joined = routes(layout).find((one) => one.edge.kind === "draft")!
    expect(joined.ends[1]).toEqual([draft.x, draft.y + draft.height / 2])
    // with nothing known of what is plugged in, the map is as it was
    expect(laidOut(map).nodes).toHaveLength(layout.nodes.length - 1)
    // a board whose chip was read says what it has, in a row more: its card is taller,
    // still level with the draft's, and what is under it stands clear of it
    const read = laidOut(
      map,
      new Map<string, Connection>([
        [
          firmwareKey("speaker", "main"),
          {
            state: "unknown",
            boards: [
              { ...seen, chip: { family: "esp32s3", flash: 4, psram: 2 } },
            ],
            fits: true,
          },
        ],
      ])
    )
    const of = (id: string) => read.nodes.find((node) => node.id === id)!
    const taller = of(nodeId("speaker", "device", "main"))
    expect(taller.height).toBe(device.height + 44)
    expect(taller.y).toBe(of(nodeId("speaker", "draft", "main")).y)
    for (const node of read.nodes)
      if (node.id !== taller.id && node.x === taller.x)
        expect(
          node.y >= taller.y + taller.height || node.y + node.height <= taller.y
        ).toBe(true)
    expect(of(nodeId("speaker", "firmware", "tool")).y).toBeGreaterThanOrEqual(
      taller.y + taller.height
    )
  })

  it("stands a board's Test card beside it where its firmware has tests, joined straight across", () => {
    const tested = (bench: MapFirmware["bench"]) => ({
      group: null,
      projects: [
        project("speaker", {
          here: true,
          boards: [board("main"), board("other")],
          firmware: [
            { ...firmware("main", "main"), bench },
            { ...firmware("next", "other"), bench },
          ],
        }),
      ],
    })
    const led = readTest("led", { name: "LED", about: "a", send: ["led"] })
    const plugged = new Map<string, Connection>([
      [
        firmwareKey("speaker", "main"),
        {
          state: "unknown",
          boards: [
            {
              port: "/dev/cu.usbmodem1101",
              vid: 0x303a,
              pid: 0x1001,
              serial: null,
              product: null,
              blank: false,
              chip: null,
              denied: false,
            },
          ],
          fits: true,
        },
      ],
    ])
    const shut = laidOut(tested([]), plugged)
    const open = laidOut(tested([led]), plugged)
    const at = (id: string) => open.nodes.find((node) => node.id === id)!
    const device = at(nodeId("speaker", "device", "main"))
    const bench = at(nodeId("speaker", "bench", "main"))
    expect(shut.nodes.some((node) => node.kind === "bench")).toBe(false)
    expect(bench).toMatchObject({
      x: device.x + device.width + CARD.across,
      y: device.y,
      width: BENCH_WIDTH,
      height: CARD.height.bench,
    })
    const line = routes(open).find((one) => one.edge.kind === "bench")!
    expect(line.ends).toEqual([
      [device.x + device.width, device.y + CARD.status],
      [bench.x, device.y + CARD.status],
    ])
    // what stands under it is clear of it
    const next = at(nodeId("speaker", "firmware", "next"))
    expect(next.y).toBeGreaterThanOrEqual(bench.y + bench.height)
    // and none for a firmware with no board plugged in, tests or not
    expect(
      open.nodes.some((node) => node.id === nodeId("speaker", "bench", "next"))
    ).toBe(false)
  })

  it("puts the project it is opened in first, the ones it connects to next, and joins them once", () => {
    const { nodes, edges } = laidOut({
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
    expect(downward(nodes)).toEqual(["speaker", "mic", "stand"])
    // each project's cards under the last's, with room for a line between to turn in
    const models = nodes.filter((node) => node.kind === "model")
    const foot = Math.max(
      ...nodes
        .filter((node) => node.project === "speaker")
        .map((node) => node.y + node.height)
    )
    expect(models.find((node) => node.project === "mic")!.y).toBe(
      foot + CARD.apart
    )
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

  it("puts a second project it connects to over it, for neither line to cross the other's cards", () => {
    const { nodes } = laidOut({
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
    expect(downward(nodes)).toEqual(["clip", "speaker", "mic", "stand"])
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
    // or says how it stands under its name: only roughed out, or being built
    expect(boardSays(board("main"))).toBeNull()
    expect(boardSays({ ...board("main"), finished: false })).toBe("unfinished")
    expect(boardHeight({ ...board("main"), finished: false })).toBe(
      CARD.height.board + CARD.saying
    )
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
  it("draws each line on its own, square with round corners, and a link's turn between its cards", () => {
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
    // the link turns in the middle of the room between the two boards it joins
    const link = drawn.find((one) => one.edge.kind === "link")!
    const node = (id: string) => layout.nodes.find((one) => one.id === id)!
    const main = node(nodeId("speaker", "board", "main"))
    const mic = node(nodeId("mic", "board", "mic"))
    expect(link.mid[1]).toBe((main.y + main.height + mic.y) / 2)
  })
})

describe("firmwareLines", () => {
  it("says only what is worth knowing, and the card is as tall as that", () => {
    const none = firmware("main", "main")
    expect(firmwareLines(none, board("main"))).toEqual([])
    // a draft never written to a board: nothing to say, its card says so
    const drafted = {
      ...none,
      version: "1.2.0",
      now: "1.2.1-dev+abc",
      build: { ok: true, version: "1.2.1-dev+abc" },
      flashed: { version: "1.2.0", at: "2026-11-28T10:00:00Z" },
      flashedRelease: { version: "1.2.0", at: "2026-11-28T10:00:00Z" },
    }
    expect(firmwareLines(drafted, board("main"))).toEqual([])
    // the draft written to a board, as it is now
    const on = (version: string) => ({
      ...drafted,
      flashedDraft: { version, at: "2026-11-29T10:00:00Z" },
    })
    expect(firmwareLines(on("1.2.1-dev+abc"), board("main"))).toEqual([])
    // and changed since: whatever the board has been written with after it
    expect(firmwareLines(on("1.2.1-dev+aaa"), board("main"))).toEqual(["newer"])
    expect(
      firmwareLines(
        {
          ...on("1.2.1-dev+aaa"),
          build: { ok: false, version: "1.2.1-dev+abd" },
        },
        board("main")
      )
    ).toEqual(["failed", "newer"])
    expect(
      firmwareLines(
        { ...drafted, builtFor: "A", undecided: 2 },
        { ...board("main"), revision: "B" }
      )
    ).toEqual(["behind", "undecided"])
    expect([0, 1, 2].map(firmwareHeight)).toEqual([
      CARD.height.firmware,
      CARD.height.firmware + 44,
      CARD.height.firmware + 68,
    ])
  })
})

describe("firmwareCards", () => {
  it("are its release, its draft beside it with what there is to say, or the draft alone", () => {
    const released = firmware("main", "main")
    const failed = { build: { ok: false, version: "x" } }
    expect(firmwareCards({ ...released, ...failed }, board("main"))).toEqual([
      { kind: "firmware", lines: ["failed"] },
    ])
    const drafted = { ...released, ...failed, now: "1.0.1-dev+abc" }
    expect(firmwareCards(drafted, board("main"))).toEqual([
      { kind: "firmware", lines: [] },
      { kind: "draft", lines: ["failed"] },
    ])
    expect(
      firmwareCards(
        { ...drafted, version: "0.0.0", released: false, now: "0.0.1-dev+abc" },
        null
      )
    ).toEqual([{ kind: "draft", lines: ["failed"] }])
    // nothing known of its code: the one card
    expect(firmwareCards({ ...released, now: null }, null)).toEqual([
      { kind: "firmware", lines: [] },
    ])
  })
})

describe("firmwareAtWork", () => {
  it("is what was worked on since the turn began, for as long as the turn goes on", () => {
    const began = 1_000_000
    const all = [
      { ...firmware("main", "main"), touched: began + 5_000 },
      { ...firmware("old", null), touched: began - 1 },
      firmware("never", null),
    ]
    expect(firmwareAtWork(all, began)).toEqual(["main"])
    // no turn under way: an agent is at none of them
    expect(firmwareAtWork(all, null)).toEqual([])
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
    expect(firmwareTag(released)).toEqual({ version: "1.1.0", draft: false })
    expect(firmwareTag(drafted)).toEqual({ version: "1.1.1", draft: true })
    // never released: a draft of the first
    expect(firmwareTag(fresh)).toEqual({ version: "0.0.1", draft: true })
    // unknown: the last release, or nothing
    expect(firmwareTag({ ...released, now: null })?.version).toBe("1.1.0")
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
