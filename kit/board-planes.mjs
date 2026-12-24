// The poured copper of a circuit board, checked, for Enclose (https://enclose.dev): the
// planes of ground and power, and what is poured round its wires. The checks a board is
// ordered by say what it finds (kit/board-check.mjs), and so does trying a routing out
// (kit/board-try.mjs).
//
// tscircuit says nothing of either of these, and a board with one of them can pass all of
// its own checks:
//
//   - a pour the board asks for that is not on it. tscircuit takes one off that no pin or
//     via of its net comes down to, whatever its size: a whole ground plane, say;
//   - a net that is poured, and is in pieces: where a wire, or the shape it was poured in,
//     has cut a plane in two, or a pin's own copper stops short of it, some of its pins
//     are joined to nothing that the others are.
//
// What copper touches what is worked out from the board as it was built, layer by layer:
// its pours, pads, vias and wires.

/** How near two pieces of copper are when they are one, mm. */
const TOUCHING = 0.001
/** How many pins of a piece are named. */
const NAMED = 6

/**
 * For the RootCircuit that a board is made with (see board-run.mjs): has the board say
 * which pours it was given, as `enclose_pours` on its pcb_board, for one that was taken
 * off to be missed. It is the body of a class, as text.
 */
export const NOTING_POURS = `
  getCircuitJson() {
    const made = super.getCircuitJson()
    try {
      const enclose_pours = this.selectAll("copperpour").map((pour) => ({
        net: String(pour._parsedProps.connectsTo).replace(/^net\\./, ""),
        layer: pour._parsedProps.layer,
      }))
      return made.map((one) =>
        one.type === "pcb_board" ? { ...one, enclose_pours } : one
      )
    } catch {
      // what was asked for is not known, and none is missed
      return made
    }
  }
`

const list = (names) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`

// A shape is rings of points, the first round it and the rest its holes, and how far its
// copper goes out past them. A wire is one ring of two points, which holds nothing.
const shapeOf = (rings, reach = 0, layers = []) => {
  const xs = rings[0].map((p) => p[0])
  const ys = rings[0].map((p) => p[1])
  return {
    rings,
    reach,
    layers,
    box: [Math.min(...xs) - reach, Math.min(...ys) - reach, Math.max(...xs) + reach, Math.max(...ys) + reach],
  }
}
const round = (x, y, diameter, layers) => shapeOf([[[x, y], [x, y]]], diameter / 2, layers)
const turned = (x, y, degrees) => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  return ([u, v]) => [x + u * c - v * s, y + u * s + v * c]
}
const box = (x, y, w, h, degrees, layers) =>
  shapeOf([[[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(turned(x, y, degrees))], 0, layers)
const pill = (x, y, w, h, degrees, layers) => {
  const along = Math.abs(w - h) / 2
  const ends = w > h ? [[-along, 0], [along, 0]] : [[0, -along], [0, along]]
  return shapeOf([ends.map(turned(x, y, degrees))], Math.min(w, h) / 2, layers)
}

/** A pad, or a plated hole's pad, as a shape. */
function padShape(one) {
  const { x, y } = one
  const layers = one.layers ?? [one.layer]
  const turn = one.ccw_rotation ?? 0
  if (one.points?.length > 2) return shapeOf([one.points.map((p) => [p.x, p.y])], 0, layers)
  if (one.rect_pad_width)
    return box(x, y, one.rect_pad_width, one.rect_pad_height, one.rect_ccw_rotation ?? 0, layers)
  const w = one.outer_width ?? one.width ?? one.outer_diameter ?? 2 * (one.radius ?? 0)
  const h = one.outer_height ?? one.height ?? w
  if (/pill|oval/.test(one.shape)) return pill(x, y, w, h, turn, layers)
  if (/rect/.test(one.shape)) return box(x, y, w, h, turn, layers)
  return round(x, y, Math.min(w, h), layers)
}

const closed = (shape) => shape.rings[0].length > 2

/** Whether a point is in a shape, and in none of its holes. */
function holds(shape, [x, y]) {
  let within = false
  for (const ring of shape.rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i]
      const [bx, by] = ring[j]
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within
    }
  return within
}

const fromLine = (px, py, ax, ay, bx, by) => {
  const [dx, dy] = [bx - ax, by - ay]
  const long = dx * dx + dy * dy
  const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / long))
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}

/** How far two lines are from each other: nothing, where they cross. */
function apart([ax, ay, bx, by], [cx, cy, dx, dy]) {
  const side = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px))
  if (
    side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 &&
    side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0
  )
    return 0
  return Math.min(
    fromLine(ax, ay, cx, cy, dx, dy),
    fromLine(bx, by, cx, cy, dx, dy),
    fromLine(cx, cy, ax, ay, bx, by),
    fromLine(dx, dy, ax, ay, bx, by)
  )
}

/** The lines of a shape that come into a box. */
function linesIn(shape, [x0, y0, x1, y1]) {
  const lines = []
  for (const ring of shape.rings)
    for (let i = 0; i < (ring.length > 2 ? ring.length : 1); i++) {
      const [ax, ay] = ring[i]
      const [bx, by] = ring[(i + 1) % ring.length]
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue
      lines.push([ax, ay, bx, by])
    }
  return lines
}

/** Whether two shapes are one piece of copper. */
function touch(a, b) {
  if (!a.layers.some((layer) => b.layers.includes(layer))) return false
  const near = a.reach + b.reach + TOUCHING
  const [p, q] = [a.box, b.box]
  if (p[0] > q[2] + TOUCHING || q[0] > p[2] + TOUCHING || p[1] > q[3] + TOUCHING || q[1] > p[3] + TOUCHING) return false
  if (closed(b) && holds(b, a.rings[0][0])) return true
  if (closed(a) && holds(a, b.rings[0][0])) return true
  const both = [Math.max(p[0], q[0]) - near, Math.max(p[1], q[1]) - near, Math.min(p[2], q[2]) + near, Math.min(p[3], q[3]) + near]
  const others = linesIn(b, both)
  return linesIn(a, both).some((one) => others.some((other) => apart(one, other) <= near))
}

/**
 * What is wrong with the poured copper of a board, given as tscircuit has it
 * (circuit.json): a line for each thing, and none where nothing is.
 */
export function planesOf(circuit) {
  const of = (type) => circuit.filter((one) => one.type === type)
  const pours = of("pcb_copper_pour")
  const board = of("pcb_board")[0]
  const nets = new Map(of("source_net").map((one) => [one.source_net_id, one]))
  const wrong = []

  // the pours it was given, and is without
  const said = new Set()
  for (const { net, layer } of board?.enclose_pours ?? []) {
    if (said.has(`${net} ${layer}`)) continue
    said.add(`${net} ${layer}`)
    if (pours.some((one) => one.layer === layer && nets.get(one.source_net_id)?.name === net)) continue
    wrong.push(
      `The ${net} poured on ${layer} is not on the board: no pin or via of ${net} comes down to it there, and tscircuit leaves such a pour off. Give its pins their vias, as the reference says under Planes of ground and power.`
    )
  }

  // the nets that are poured, and what copper each has
  const keyOfNet = (id) => nets.get(id)?.subcircuit_connectivity_map_key
  const poured = new Map()
  for (const pour of pours) {
    const key = keyOfNet(pour.source_net_id)
    if (!key) continue
    if (!poured.has(key)) poured.set(key, { name: nets.get(pour.source_net_id).name, copper: [] })
    const points = (ring) => ring.vertices.map((p) => [p.x, p.y])
    const rings = pour.brep_shape
      ? [pour.brep_shape.outer_ring, ...(pour.brep_shape.inner_rings ?? [])].map(points).filter((ring) => ring.length > 2)
      : pour.points
        ? [pour.points.map((p) => [p.x, p.y])]
        : null
    poured.get(key).copper.push(
      rings
        ? shapeOf(rings, 0, [pour.layer])
        : box(pour.center.x, pour.center.y, pour.width, pour.height, pour.rotation ?? 0, [pour.layer])
    )
  }
  if (poured.size === 0) return wrong

  const parts = new Map(of("source_component").map((one) => [one.source_component_id, one.name]))
  const sourcePorts = new Map(of("source_port").map((one) => [one.source_port_id, one]))
  const ports = new Map(of("pcb_port").map((one) => [one.pcb_port_id, sourcePorts.get(one.source_port_id)]))
  const traces = new Map(of("source_trace").map((one) => [one.source_trace_id, one]))
  const keyOfPort = (id) => ports.get(id)?.subcircuit_connectivity_map_key
  const add = (key, shape, port = null) => {
    if (poured.has(key)) poured.get(key).copper.push(port ? { ...shape, port } : shape)
  }
  for (const pad of [...of("pcb_smtpad"), ...of("pcb_plated_hole")])
    if (pad.pcb_port_id) add(keyOfPort(pad.pcb_port_id), padShape(pad), ports.get(pad.pcb_port_id))
  const count = board?.num_layers ?? 2
  const all = ["top", ...Array.from({ length: Math.max(0, count - 2) }, (_, i) => `inner${i + 1}`), "bottom"]
  const vias = new Map(of("pcb_via").map((via) => [`${via.x.toFixed(3)} ${via.y.toFixed(3)}`, via]))
  const keyOfTrace = (trace) =>
    traces.get(trace.source_trace_id)?.subcircuit_connectivity_map_key ??
    keyOfNet(trace.source_trace_id) ??
    [...(trace.connectsTo ?? []), ...trace.route.flatMap((p) => [p.start_pcb_port_id, p.end_pcb_port_id])]
      .map((id) => keyOfPort(id) ?? keyOfNet(id))
      .find(Boolean)
  for (const via of vias.values())
    add(
      via.subcircuit_connectivity_map_key ?? keyOfNet(via.source_net_id) ?? keyOfPort(via.pcb_port_ids?.[0]),
      round(via.x, via.y, via.outer_diameter, via.layers ?? all)
    )
  for (const trace of of("pcb_trace")) {
    const key = keyOfTrace(trace)
    if (!poured.has(key)) continue
    trace.route.forEach((from, i) => {
      if (from.route_type === "via") {
        const via = vias.get(`${from.x.toFixed(3)} ${from.y.toFixed(3)}`)
        add(key, round(from.x, from.y, via?.outer_diameter ?? from.outer_diameter ?? 0.3, via?.layers ?? all))
      }
      const to = trace.route[i + 1]
      if (!to || from.x === undefined || to.x === undefined) return
      const layer = from.route_type === "via" ? from.to_layer : from.layer
      if (layer !== (to.route_type === "via" ? to.from_layer : to.layer)) return
      add(key, shapeOf([[[from.x, from.y], [to.x, to.y]]], (from.width ?? to.width ?? 0.1) / 2, [layer]))
    })
  }

  // the pieces each is in: those with a pin in them, for one without joins nothing up
  const inside = of("source_component_internal_connection").map((one) => one.source_port_ids)
  for (const { name, copper } of poured.values()) {
    const under = copper.map((_, i) => i)
    const root = (i) => {
      while (under[i] !== i) i = under[i] = under[under[i]]
      return i
    }
    for (let i = 0; i < copper.length; i++)
      for (let j = i + 1; j < copper.length; j++)
        if (root(i) !== root(j) && touch(copper[i], copper[j])) under[root(j)] = root(i)
    // (pins that a part joins up in itself, as a switch does, are joined; and so are those
    // of one name's pads, where a pin has several)
    const at = new Map()
    copper.forEach((one, i) => {
      if (one.port) at.set(one.port.source_port_id, [...(at.get(one.port.source_port_id) ?? []), i])
    })
    for (const together of [...at.keys()].map((id) => [id]).concat(inside)) {
      const [first, ...others] = together.flatMap((id) => at.get(id) ?? [])
      for (const one of others) under[root(one)] = root(first)
    }
    const pieces = new Map()
    copper.forEach((one, i) => {
      if (!one.port) return
      const pin = `${parts.get(one.port.source_component_id) ?? "?"}.${one.port.pin_number ? `pin${one.port.pin_number}` : one.port.name}`
      pieces.set(root(i), (pieces.get(root(i)) ?? new Set()).add(pin))
    })
    if (pieces.size <= 1) continue
    const [, ...loose] = [...pieces.values()].sort((a, b) => b.size - a.size)
    wrong.push(
      `${name} is in ${pieces.size} pieces that no copper joins. Cut off from the most of it: ${loose
        .map((pins) => {
          const names = [...pins]
          return names.length > NAMED ? `${names.slice(0, NAMED).join(", ")} and ${names.length - NAMED} more` : list(names)
        })
        .slice(0, NAMED)
        .join("; ")}${loose.length > NAMED ? `; and ${loose.length - NAMED} pieces more` : ""}. Join the plane up round what cuts it, or give those pins a way to it.`
    )
  }
  return wrong
}
