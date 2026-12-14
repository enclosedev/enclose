// What a part's surfaces come to as a whole: whether they close a volume, and which way
// is into it. A cut through a part that is closed leaves a face that can be filled in;
// through one that is not, there is no telling its inside from its outside.

import { weld } from "./contours"

type Mesh = { position: ArrayLike<number>; index: ArrayLike<number> }

/** The power of two at least `n`, for masking hashes into a flat table. */
function tableSize(n: number): number {
  let size = 16
  while (size < n) size <<= 1
  return size
}

/**
 * Whether the triangles of a part's meshes, taken together, close a volume: every line
 * between two points is the side of two triangles, or of four, and never of one alone.
 * And for each mesh, which way each of its points moves when the part is drawn in a
 * little: into the part, by the faces that meet there (x y z a point, one long).
 */
export function shellOf(
  meshes: Mesh[],
  prewelded?: { ids: Uint32Array[]; count: number }
): {
  closed: boolean
  inward: Float32Array[]
} {
  const { ids, count } = prewelded ?? weld(meshes.map((mesh) => mesh.position))
  // The way out of the part at each point: the ways its faces face there, each counting
  // for as much of the turn about the point as it takes up. Counted so, it does not
  // matter how a face happens to be cut into triangles.
  const out = new Float64Array(count * 3)
  let totalTriangles = 0
  for (let m = 0; m < meshes.length; m++)
    totalTriangles += Math.floor(meshes[m].index.length / 3)
  if (totalTriangles === 0) {
    return {
      closed: false,
      inward: meshes.map(({ position }) => new Float32Array(position.length)),
    }
  }

  // Flat open-addressed table tracking how many triangles share each undirected edge
  // (only odd vs even matters, tracked via `odd` count).
  let cap = tableSize(totalTriangles * 3)
  let mask = cap - 1
  let keysLo = new Int32Array(cap)
  let keysHi = new Int32Array(cap)
  let parity = new Int8Array(cap) // -1 = empty, 0 = even uses, 1 = odd uses
  parity.fill(-1)
  let used = 0
  let odd = 0

  const grow = () => {
    const oldLo = keysLo
    const oldHi = keysHi
    const oldParity = parity
    cap <<= 1
    mask = cap - 1
    keysLo = new Int32Array(cap)
    keysHi = new Int32Array(cap)
    parity = new Int8Array(cap)
    parity.fill(-1)
    for (let i = 0; i < oldParity.length; i++) {
      const p = oldParity[i]
      if (p < 0) continue
      const lo = oldLo[i]
      const hi = oldHi[i]
      let slot = (Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca77)) & mask
      while (parity[slot] >= 0) slot = (slot + 1) & mask
      keysLo[slot] = lo
      keysHi[slot] = hi
      parity[slot] = p
    }
  }

  const bump = (a: number, b: number) => {
    const low = a < b ? a : b
    const high = a < b ? b : a
    let slot = (Math.imul(low, 0x9e3779b1) ^ Math.imul(high, 0x85ebca77)) & mask
    for (;;) {
      const p = parity[slot]
      if (p < 0) {
        keysLo[slot] = low
        keysHi[slot] = high
        parity[slot] = 1
        odd++
        if (++used * 4 >= cap * 3) grow()
        return
      }
      if (keysLo[slot] === low && keysHi[slot] === high) {
        const next = p ^ 1
        parity[slot] = next
        odd += next === 1 ? 1 : -1
        return
      }
      slot = (slot + 1) & mask
    }
  }

  let triangles = 0
  for (let m = 0; m < meshes.length; m++) {
    const { position, index } = meshes[m]
    const meshIds = ids[m]
    for (let t = 0; t + 2 < index.length; t += 3) {
      const c0 = index[t]
      const c1 = index[t + 1]
      const c2 = index[t + 2]
      const p0 = meshIds[c0]
      const p1 = meshIds[c1]
      const p2 = meshIds[c2]
      if (p0 === p1 || p1 === p2 || p2 === p0) continue

      const o0 = c0 * 3
      const o1 = c1 * 3
      const o2 = c2 * 3
      const x0 = position[o0]
      const y0 = position[o0 + 1]
      const z0 = position[o0 + 2]
      const x1 = position[o1]
      const y1 = position[o1 + 1]
      const z1 = position[o1 + 2]
      const x2 = position[o2]
      const y2 = position[o2 + 1]
      const z2 = position[o2 + 2]

      const e01x = x1 - x0
      const e01y = y1 - y0
      const e01z = z1 - z0
      const e02x = x2 - x0
      const e02y = y2 - y0
      const e02z = z2 - z0
      const nx = e01y * e02z - e01z * e02y
      const ny = e01z * e02x - e01x * e02z
      const nz = e01x * e02y - e01y * e02x
      const area = Math.sqrt(nx * nx + ny * ny + nz * nz)
      if (area === 0) continue

      triangles++
      const invArea = 1 / area
      const ux = nx * invArea
      const uy = ny * invArea
      const uz = nz * invArea

      const e12x = x2 - x1
      const e12y = y2 - y1
      const e12z = z2 - z1
      const l01 = Math.sqrt(e01x * e01x + e01y * e01y + e01z * e01z)
      const l02 = Math.sqrt(e02x * e02x + e02y * e02y + e02z * e02z)
      const l12 = Math.sqrt(e12x * e12x + e12y * e12y + e12z * e12z)

      const cos0 = (e01x * e02x + e01y * e02y + e01z * e02z) / (l01 * l02)
      const turn0 = Math.acos(cos0 < -1 ? -1 : cos0 > 1 ? 1 : cos0)
      const q0 = p0 * 3
      out[q0] += ux * turn0
      out[q0 + 1] += uy * turn0
      out[q0 + 2] += uz * turn0

      const cos1 = (-e01x * e12x - e01y * e12y - e01z * e12z) / (l01 * l12)
      const turn1 = Math.acos(cos1 < -1 ? -1 : cos1 > 1 ? 1 : cos1)
      const q1 = p1 * 3
      out[q1] += ux * turn1
      out[q1 + 1] += uy * turn1
      out[q1 + 2] += uz * turn1

      // the three angles of a triangle sum to pi
      const turn2 = Math.PI - turn0 - turn1
      const q2 = p2 * 3
      out[q2] += ux * turn2
      out[q2 + 1] += uy * turn2
      out[q2 + 2] += uz * turn2

      bump(p0, p1)
      bump(p1, p2)
      bump(p2, p0)
    }
  }

  const closed = triangles > 0 && odd === 0

  const inward = meshes.map(({ position }, m) => {
    const meshIds = ids[m]
    const ways = new Float32Array(position.length)
    const length = (position.length / 3) | 0
    for (let i = 0; i < length; i++) {
      const point = meshIds[i] * 3
      const ox = out[point]
      const oy = out[point + 1]
      const oz = out[point + 2]
      const len = Math.sqrt(ox * ox + oy * oy + oz * oz)
      if (len === 0) continue
      const inv = -1 / len
      const dst = i * 3
      ways[dst] = ox * inv
      ways[dst + 1] = oy * inv
      ways[dst + 2] = oz * inv
    }
    return ways
  })
  return { closed, inward }
}
