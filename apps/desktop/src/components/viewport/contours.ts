// Where a curved face may show its outline.
//
// A face that bends has no edge of its own where it turns away from the eye: the side of
// a cylinder, seen from the side, ends at nothing the CAD drew. Its outline runs along
// the lines between its triangles instead, and which of those it is depends on where it
// is looked at from. So each such line is kept with the way its two triangles face, and
// what draws them shows only the ones with one triangle facing the eye and one away.

/** The lines of a part's surfaces that may turn out to be its outline, as they are drawn. */
export type Contours = {
  /** x1 y1 z1 x2 y2 z2 per line, model mm */
  ends: Float32Array
  /** for each line, the way each of the two triangles that meet at it faces: 3 + 3 */
  ways: Float32Array
}

/** Triangles nearer than this to lying in one plane, in degrees, never part at an outline. */
const FLAT = 0.25
/** Two points nearer than this, in mm, are one. */
const GRAIN = 1e-4

/** The power of two at least `n`, for masking hashes into a flat table. */
function tableSize(n: number): number {
  let size = 16
  while (size < n) size <<= 1
  return size
}

/**
 * Which points are the same point. A mesh writes a point once for each face that has a
 * corner at it; here every writing of it, in any of the lists, gets the one number.
 */
export function weld(lists: ArrayLike<number>[]): {
  /** for each list, the number of each of its points */
  ids: Uint32Array[]
  /** how many different points there are */
  count: number
} {
  let total = 0
  for (let l = 0; l < lists.length; l++) total += (lists[l].length / 3) | 0
  if (total === 0) return { ids: lists.map(() => new Uint32Array(0)), count: 0 }

  // Each point is known by a number made from where it is, to the grain, kept in a flat
  // bucket table with chained links so large meshes do not allocate Map entries or keys.
  const cap = tableSize(total * 2)
  const mask = cap - 1
  const buckets = new Int32Array(cap)
  buckets.fill(-1)
  const next = new Int32Array(total)
  const at = new Float64Array(total * 3)
  let count = 0

  const ids = lists.map((position) => {
    const length = (position.length / 3) | 0
    const welded = new Uint32Array(length)
    for (let i = 0; i < length; i++) {
      const o = i * 3
      const x = Math.round(position[o] / GRAIN)
      const y = Math.round(position[o + 1] / GRAIN)
      const z = Math.round(position[o + 2] / GRAIN)
      const bucket =
        (Math.imul(x, 0x9e3779b1) ^
          Math.imul(y, 0x85ebca77) ^
          Math.imul(z, 0xc2b2ae3d)) &
        mask
      let id = buckets[bucket]
      let last = -1
      while (
        id >= 0 &&
        !(at[id * 3] === x && at[id * 3 + 1] === y && at[id * 3 + 2] === z)
      ) {
        last = id
        id = next[id]
      }
      if (id < 0) {
        id = count++
        next[id] = -1
        const p = id * 3
        at[p] = x
        at[p + 1] = y
        at[p + 2] = z
        if (last < 0) buckets[bucket] = id
        else next[last] = id
      }
      welded[i] = id
    }
    return welded
  })
  return { ids, count }
}

/**
 * The lines between the triangles of one mesh at which it may turn away from the eye.
 * `smooth` says whether two triangles are of one unbroken surface: where they are not,
 * the line between them is an edge in its own right and is drawn as one already.
 */
export function contoursOf(
  position: ArrayLike<number>,
  index: ArrayLike<number>,
  smooth: (triangle: number, other: number, cos: number) => boolean,
  prewelded?: Uint32Array
): { ends: number[]; ways: number[] } {
  const welded = prewelded ?? weld([position]).ids[0]

  const triangles = Math.floor(index.length / 3)
  if (triangles === 0) return { ends: [], ways: [] }
  const facing = new Float64Array(triangles * 3)
  for (let t = 0; t < triangles; t++) {
    const ti = t * 3
    const a = index[ti] * 3
    const b = index[ti + 1] * 3
    const c = index[ti + 2] * 3
    const ax = position[a]
    const ay = position[a + 1]
    const az = position[a + 2]
    const ux = position[b] - ax
    const uy = position[b + 1] - ay
    const uz = position[b + 2] - az
    const vx = position[c] - ax
    const vy = position[c + 1] - ay
    const vz = position[c + 2] - az
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz)
    // a triangle with no area faces no way: left at nought, it pairs with nothing
    if (length > 0) {
      const inv = 1 / length
      facing[ti] = nx * inv
      facing[ti + 1] = ny * inv
      facing[ti + 2] = nz * inv
    }
  }

  const ends: number[] = []
  const ways: number[] = []
  const flat = Math.cos((FLAT * Math.PI) / 180)
  // Flat open-addressed table keyed by (low, high) welded vertex ids: holds the first
  // triangle found at each line, or -1 once the line has had its two, or -2 when empty.
  let cap = tableSize(triangles * 3)
  let mask = cap - 1
  let keysLo = new Int32Array(cap)
  let keysHi = new Int32Array(cap)
  let vals = new Int32Array(cap)
  vals.fill(-2)
  let used = 0

  const grow = () => {
    const oldLo = keysLo
    const oldHi = keysHi
    const oldVals = vals
    cap <<= 1
    mask = cap - 1
    keysLo = new Int32Array(cap)
    keysHi = new Int32Array(cap)
    vals = new Int32Array(cap)
    vals.fill(-2)
    for (let i = 0; i < oldVals.length; i++) {
      const v = oldVals[i]
      if (v === -2) continue
      const lo = oldLo[i]
      const hi = oldHi[i]
      let slot = (Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca77)) & mask
      while (vals[slot] !== -2) slot = (slot + 1) & mask
      keysLo[slot] = lo
      keysHi[slot] = hi
      vals[slot] = v
    }
  }

  for (let t = 0; t < triangles; t++) {
    const ti = t * 3
    const fx = facing[ti]
    const fy = facing[ti + 1]
    const fz = facing[ti + 2]
    if (fx === 0 && fy === 0 && fz === 0) continue
    const i0 = index[ti]
    const i1 = index[ti + 1]
    const i2 = index[ti + 2]
    const w0 = welded[i0]
    const w1 = welded[i1]
    const w2 = welded[i2]
    for (let side = 0; side < 3; side++) {
      let from: number
      let to: number
      let wa: number
      let wb: number
      if (side === 0) {
        from = i0
        to = i1
        wa = w0
        wb = w1
      } else if (side === 1) {
        from = i1
        to = i2
        wa = w1
        wb = w2
      } else {
        from = i2
        to = i0
        wa = w2
        wb = w0
      }
      if (wa === wb) continue
      const low = wa < wb ? wa : wb
      const high = wa < wb ? wb : wa
      let slot =
        (Math.imul(low, 0x9e3779b1) ^ Math.imul(high, 0x85ebca77)) & mask
      let other = -2
      for (;;) {
        const v = vals[slot]
        if (v === -2) break
        if (keysLo[slot] === low && keysHi[slot] === high) {
          other = v
          break
        }
        slot = (slot + 1) & mask
      }
      if (other === -2) {
        keysLo[slot] = low
        keysHi[slot] = high
        vals[slot] = t
        if (++used * 4 >= cap * 3) grow()
        continue
      }
      vals[slot] = -1
      if (other < 0) continue
      const oi = other * 3
      const ox = facing[oi]
      const oy = facing[oi + 1]
      const oz = facing[oi + 2]
      const cos = fx * ox + fy * oy + fz * oz
      if (cos >= flat || !smooth(t, other, cos)) continue
      const fp = from * 3
      const tp = to * 3
      ends.push(
        position[fp],
        position[fp + 1],
        position[fp + 2],
        position[tp],
        position[tp + 1],
        position[tp + 2]
      )
      ways.push(fx, fy, fz, ox, oy, oz)
    }
  }
  return { ends, ways }
}
