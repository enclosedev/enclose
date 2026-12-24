import path from "node:path"

import { beforeAll, describe, expect, it } from "vitest"

// What the kit's board-planes.mjs says of the poured copper of a board.
type Element = Record<string, unknown> & { type: string }
let planesOf: (circuit: Element[]) => string[]
let NOTING_POURS: string
beforeAll(async () => {
  const kit = path.join(import.meta.dirname, "../../../kit/board-planes.mjs")
  ;({ planesOf, NOTING_POURS } = await import(kit))
})

const ring = (points: number[][]) => ({
  vertices: points.map(([x, y]) => ({ x, y })),
})
const area = (x0: number, y0: number, x1: number, y1: number) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
]
const pour = (outer: number[][], holes: number[][][] = []): Element => ({
  type: "pcb_copper_pour",
  shape: "brep",
  layer: "inner1",
  source_net_id: "gnd",
  brep_shape: { outer_ring: ring(outer), inner_rings: holes.map(ring) },
})
const via = (x: number, y: number): Element => ({
  type: "pcb_via",
  x,
  y,
  outer_diameter: 0.45,
  layers: ["top", "inner1", "inner2", "bottom"],
  source_net_id: "gnd",
})
/** A capacitor's pad on the top at x, its net GND, and a wire from it to `to`. */
const pin = (n: number, x: number, to: number): Element[] => [
  { type: "source_component", source_component_id: `c${n}`, name: `C${n}` },
  {
    type: "source_port",
    source_port_id: `s${n}`,
    source_component_id: `c${n}`,
    pin_number: 1,
    subcircuit_connectivity_map_key: "net0",
  },
  { type: "pcb_port", pcb_port_id: `p${n}`, source_port_id: `s${n}` },
  {
    type: "pcb_smtpad",
    shape: "rect",
    x,
    y: 0,
    width: 0.5,
    height: 0.5,
    layer: "top",
    pcb_port_id: `p${n}`,
  },
  {
    type: "pcb_trace",
    source_trace_id: "gnd",
    route: [
      { route_type: "wire", x, y: 0, width: 0.15, layer: "top" },
      { route_type: "wire", x: to, y: 0, width: 0.15, layer: "top" },
    ],
  },
]
const board = (more: object = {}): Element[] => [
  { type: "pcb_board", num_layers: 4, ...more },
  {
    type: "source_net",
    source_net_id: "gnd",
    name: "GND",
    subcircuit_connectivity_map_key: "net0",
  },
]
const pins = [...pin(1, -5, -4), ...pin(2, 5, 4), via(-4, 0), via(4, 0)]

describe("planesOf", () => {
  it("finds nothing wrong with a plane that every pin comes down to", () => {
    const asked = { enclose_pours: [{ net: "GND", layer: "inner1" }] }
    expect(
      planesOf([...board(asked), ...pins, pour(area(-8, -5, 8, 5))])
    ).toEqual([])
  })

  it("misses one that was asked for and is not there", () => {
    const asked = {
      enclose_pours: [
        { net: "GND", layer: "inner1" },
        { net: "GND", layer: "inner2" },
      ],
    }
    const [said, ...more] = planesOf([
      ...board(asked),
      ...pins,
      pour(area(-8, -5, 8, 5)),
    ])
    expect(said).toContain("The GND poured on inner2 is not on the board")
    expect(more).toEqual([])
  })

  it("says which pins are cut off by a plane in two", () => {
    const halves = [pour(area(-8, -5, -1, 5)), pour(area(1, -5, 8, 5))]
    const [said] = planesOf([...board(), ...pins, ...pin(3, -7, -4), ...halves])
    expect(said).toContain("GND is in 2 pieces")
    expect(said).toContain("Cut off from the most of it: C2.pin1.")
    // joined by a wire over the gap, on another layer
    const over: Element = {
      type: "pcb_trace",
      source_trace_id: "gnd",
      route: [
        { route_type: "wire", x: -4, y: 0, width: 0.3, layer: "bottom" },
        { route_type: "wire", x: 4, y: 0, width: 0.3, layer: "bottom" },
      ],
    }
    expect(planesOf([...board(), ...pins, ...halves, over])).toEqual([])
  })

  it("finds a via that stands clear in a hole of its own plane", () => {
    const whole = area(-8, -5, 8, 5)
    const clear = pour(whole, [area(3, -1, 5, 1)])
    expect(planesOf([...board(), ...pins, clear])[0]).toContain("C2.pin1")
    // and none where the hole is not clear of it
    const tight = pour(whole, [area(3.8, -1, 5, 1)])
    expect(planesOf([...board(), ...pins, tight])).toEqual([])
  })

  it("does not mind a scrap with no pin in it, or a board with nothing poured", () => {
    expect(
      planesOf([
        ...board(),
        ...pins,
        pour(area(-8, -5, 8, 5)),
        pour(area(9, -5, 10, 5)),
      ])
    ).toEqual([])
    expect(planesOf([...board(), ...pins])).toEqual([])
  })
})

describe("NOTING_POURS", () => {
  it("has a board say which pours it was given", () => {
    const Root = class {
      selectAll() {
        return [{ _parsedProps: { connectsTo: "net.GND", layer: "inner1" } }]
      }
      getCircuitJson() {
        return [{ type: "source_net" }, { type: "pcb_board", width: 10 }]
      }
    }
    const Own = new Function(
      "Root",
      `return class extends Root {${NOTING_POURS}}`
    )(Root)
    expect(new Own().getCircuitJson()).toEqual([
      { type: "source_net" },
      {
        type: "pcb_board",
        width: 10,
        enclose_pours: [{ net: "GND", layer: "inner1" }],
      },
    ])
  })
})
