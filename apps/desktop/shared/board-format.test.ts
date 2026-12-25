import { describe, expect, it } from "vitest"

import {
  copperLayerOf,
  layersOf,
  calledFrom,
  madeOf,
  readBoard,
  readCost,
  sizeOf,
  stepsTook,
  partsOf,
  unsourcedOf,
  wentBack,
} from "./board-format"

describe("readBoard", () => {
  it("reads what a board is called, and whether it is finished", () => {
    expect(readBoard({ name: "  Main   board ", finished: false })).toEqual({
      name: "Main board",
      finished: false,
      revision: null,
    })
  })

  it("reads which revision of it this is, where it says", () => {
    expect(readBoard({ revision: "B" }).revision).toBe("B")
    expect(readBoard({ revision: null }).revision).toBeNull()
    expect(() => readBoard({ revision: "the second one" })).toThrow(
      '"revision"'
    )
  })

  it("takes a board that says nothing of it to be finished, and to have no name", () => {
    expect(readBoard({})).toEqual({
      name: null,
      finished: true,
      revision: null,
    })
  })

  it("says what is wrong with one that does not read", () => {
    expect(() => readBoard([])).toThrow("is an object")
    expect(() => readBoard({ finished: "no" })).toThrow('"finished"')
  })
})

describe("calledFrom", () => {
  it("is a board's file's name, as it would be written", () => {
    expect(calledFrom("main")).toBe("Main")
    expect(calledFrom("power-board")).toBe("Power board")
  })
})

describe("sizeOf", () => {
  it("is a rectangular board's own size", () => {
    expect(
      sizeOf([
        { type: "source_board" },
        { type: "pcb_board", center: { x: 3, y: 0 }, width: 40, height: 25 },
      ])
    ).toEqual([40, 25])
  })

  it("is its outline's, where it has one", () => {
    const outline = [
      { x: -10, y: -5 },
      { x: 12, y: -5 },
      { x: 0, y: 9 },
    ]
    expect(
      sizeOf([{ type: "pcb_board", center: { x: 0, y: 0 }, outline }])
    ).toEqual([22, 14])
  })

  it("is nothing, where there is no board", () => {
    expect(sizeOf([{ type: "pcb_trace" }])).toBeNull()
    expect(sizeOf({})).toBeNull()
  })
})

describe("partsOf", () => {
  it("says what each part of a built board is, by its maker's number for it", () => {
    expect(
      partsOf([
        {
          type: "source_component",
          name: "U1",
          manufacturer_part_number: "ESP32-S3-MINI-1-N4R2",
        },
        { type: "source_component", name: "R1" },
        { type: "source_component", name: "C1", manufacturer_part_number: " " },
        { type: "pcb_component", name: "U2", manufacturer_part_number: "X" },
        null,
      ])
    ).toEqual({ U1: "ESP32-S3-MINI-1-N4R2" })
    expect(partsOf({})).toEqual({})
  })
})

describe("unsourcedOf", () => {
  /** A part as tscircuit has it: what it is, and where it is placed. */
  const part = (name: string, source: Record<string, unknown> = {}) => [
    { type: "source_component", source_component_id: name, name, ...source },
    {
      type: "pcb_component",
      pcb_component_id: `pcb-${name}`,
      source_component_id: name,
    },
  ]

  it("is every part the BOM has no JLCPCB number for, in order", () => {
    expect(
      unsourcedOf([
        ...part("U10", { ftype: "simple_chip", manufacturer_part_number: "X" }),
        ...part("U2", { ftype: "simple_chip", manufacturer_part_number: "Y" }),
        ...part("R1", {
          ftype: "simple_resistor",
          supplier_part_numbers: { jlcpcb: ["C25744"] },
        }),
        ...part("C1", {
          ftype: "simple_capacitor",
          supplier_part_numbers: { lcsc: ["C14663"] },
        }),
        ...part("L1", {
          ftype: "simple_inductor",
          supplier_part_numbers: { jlcpcb: [" "], digikey: ["445-1"] },
        }),
      ])
    ).toEqual(["L1", "U2", "U10"])
  })

  it("leaves out what the BOM leaves out: test points, parts not placed, bare holes", () => {
    expect(
      unsourcedOf([
        ...part("TP1", { ftype: "simple_test_point" }),
        { type: "source_component", source_component_id: "D1", name: "D1" },
        {
          type: "pcb_component",
          pcb_component_id: "pcb-D1",
          source_component_id: "D1",
          do_not_place: true,
        },
        ...part("H1", { ftype: "simple_chip" }),
        { type: "pcb_hole", pcb_component_id: "pcb-H1" },
      ])
    ).toEqual([])
  })

  it("has a hole with a model of its own, or pads, as a part", () => {
    expect(
      unsourcedOf([
        ...part("H1", { ftype: "simple_chip" }),
        { type: "pcb_plated_hole", pcb_component_id: "pcb-H1" },
        {
          type: "cad_component",
          pcb_component_id: "pcb-H1",
          model_step_url: "https://example.com/h.step",
        },
        ...part("J1", { ftype: "simple_chip" }),
        { type: "pcb_smtpad", pcb_component_id: "pcb-J1" },
      ])
    ).toEqual(["H1", "J1"])
  })

  it("is nothing of what is not a board", () => {
    expect(unsourcedOf({})).toEqual([])
    expect(unsourcedOf([null, 3])).toEqual([])
  })
})

describe("madeOf", () => {
  const of = (...types: string[]) => madeOf(types.map((type) => ({ type })))

  it("goes by what is on it: parts, then connections, then traces", () => {
    expect(of("pcb_board").step).toBeNull()
    expect(of("source_component").step).toBe("placed")
    expect(of("source_component", "source_trace").step).toBe("connected")
    expect(of("source_component", "source_trace", "pcb_trace").step).toBe(
      "routed"
    )
  })

  it("counts how much there is of it", () => {
    expect(
      of(
        "source_component",
        "source_component",
        "source_net",
        "source_trace",
        "source_trace",
        "source_trace",
        "pcb_via",
        "pcb_silkscreen_graphic"
      )
    ).toEqual({
      step: "connected",
      parts: 2,
      nets: 1,
      connections: 3,
      vias: 1,
      layers: 2,
      artwork: 1,
    })
    expect(madeOf([{ type: "pcb_board", num_layers: 4 }]).layers).toBe(4)
  })

  it("is nothing of what is not a board", () => {
    expect(madeOf({})).toEqual({
      step: null,
      parts: 0,
      nets: 0,
      connections: 0,
      vias: 0,
      layers: 2,
      artwork: 0,
    })
  })
})

describe("stepsTook", () => {
  it("has how long it was at each step, all told, each until the next was begun", () => {
    expect(
      stepsTook(
        [
          { step: "placing", at: 1000 },
          { step: "connecting", at: 4000 },
          { step: "routing", at: 5000 },
          { step: "checking", at: 9000 },
          // a check failed, and it was routed again
          { step: "routing", at: 10_000 },
          { step: "checking", at: 12_000 },
        ],
        13_000
      )
    ).toEqual({
      placing: 3000,
      connecting: 1000,
      routing: 6000,
      checking: 2000,
    })
  })

  it("has none for a step it never was at", () => {
    expect(
      stepsTook(
        [
          { step: "placing", at: 1000 },
          { step: "routing", at: 4000 },
        ],
        10_000
      )
    ).toEqual({
      placing: 3000,
      connecting: null,
      routing: 6000,
      checking: null,
    })
  })
})

describe("wentBack", () => {
  it("counts the times it went back to an earlier step", () => {
    expect(
      wentBack([
        { step: "placing", at: 0 },
        { step: "routing", at: 1 },
        { step: "checking", at: 2 },
        { step: "routing", at: 3 },
        { step: "checking", at: 4 },
        { step: "connecting", at: 5 },
      ])
    ).toBe(2)
    expect(wentBack([{ step: "placing", at: 0 }])).toBe(0)
  })
})

describe("layersOf", () => {
  it("says how many layers of copper a board has, as tscircuit built it", () => {
    expect(layersOf([{ type: "pcb_board", num_layers: 4 }])).toBe(4)
    expect(layersOf([{ type: "pcb_board", num_layers: 12 }])).toBe(8)
  })

  it("takes a board that does not say to have two", () => {
    expect(layersOf([{ type: "pcb_board" }])).toBe(2)
    expect(layersOf([{ type: "pcb_board", num_layers: "4" }])).toBe(2)
    expect(layersOf(null)).toBe(2)
  })
})

describe("copperLayerOf", () => {
  it("calls the first layer the top, the last the bottom, and those between inner1 on", () => {
    expect([1, 2, 3, 4].map((layer) => copperLayerOf(layer, 4))).toEqual([
      "top",
      "inner1",
      "inner2",
      "bottom",
    ])
    expect(copperLayerOf(2, 2)).toBe("bottom")
    expect(copperLayerOf(1, 1)).toBe("top")
  })
})

describe("readCost", () => {
  const row = (key: string, total: number, more = {}) => ({
    key,
    label: `${key} in full`,
    total,
    lowTotal: total * 0.9,
    highTotal: total * 1.1,
    perBoard: total / 10,
    ...more,
  })
  const written = {
    of: 1000,
    at: 2000,
    quantity: 10,
    estimate: {
      priceTableVersion: "2026-11-12",
      summary: {
        rows: [
          row("fabrication", 23.79),
          row("assembly", 86.89, { note: "Economic PCBA is not available" }),
          { key: "broken", label: "no total" },
        ],
        grandTotal: row("grand_total", 284.75),
      },
      bom: [
        {
          designators: ["U1"],
          quantity: 1,
          part: { lcsc: "C609652", stock: 4 },
        },
        {
          designators: ["R1", "R2"],
          quantity: 2,
          part: { lcsc: "C1", stock: 20 },
        },
        { designators: ["R3"], quantity: 2, part: { lcsc: "C2", stock: 19 } },
      ],
      excludedBomLines: [{ designators: ["J9"] }],
      warnings: ["one", { message: "two" }, 3],
    },
  }

  it("reads its lines, what is short, and what tscircuit warned of", () => {
    const cost = readCost(written)!
    expect(cost.of).toBe(1000)
    expect(cost.quantity).toBe(10)
    expect(cost.prices).toBe("2026-11-12")
    expect(cost.lines.map((line) => line.key)).toEqual([
      "fabrication",
      "assembly",
    ])
    expect(cost.lines[1]).toMatchObject({
      total: 86.89,
      each: 8.689,
      note: "Economic PCBA is not available",
    })
    expect(cost.total.total).toBe(284.75)
    expect(cost.total.low).toBeCloseTo(256.275)
    expect(cost.short).toEqual([
      { names: ["U1"], number: "C609652", stock: 4, needed: 10 },
      { names: ["R3"], number: "C2", stock: 19, needed: 20 },
    ])
    expect(cost.left).toEqual(["J9"])
    expect(cost.warnings).toEqual(["one", "two"])
  })

  it("is null where it is not what kit/board-cost.mjs writes", () => {
    expect(readCost(null)).toBeNull()
    expect(readCost({ ...written, of: "then" })).toBeNull()
    expect(readCost({ ...written, quantity: 0 })).toBeNull()
    expect(
      readCost({ ...written, estimate: { summary: { rows: [] } } })
    ).toBeNull()
  })
})
