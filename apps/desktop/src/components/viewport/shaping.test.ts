import * as THREE from "three"
import { describe, expect, it } from "vitest"

import {
  closing,
  OPENED,
  OPENING,
  OPENING_OVER,
  openingAt,
  shapeAt,
  SHAPES,
  standing,
  TAKING,
} from "./shaping"

const shape = (gone: number) => shapeAt(gone, new THREE.Vector3()).toArray()

describe("the box that stands in for a model being made", () => {
  it("keeps each shape for a while", () => {
    expect(shape(0)).toEqual([...SHAPES[0]])
    expect(shape(TAKING.kept)).toEqual([...SHAPES[0]])
  })

  it("goes from one shape to the next, quickly at first and then settling", () => {
    const each = TAKING.kept + TAKING.goes
    // how much of the way from the first shape to the second it has gone
    const gone = (at: number) => {
      const across = shape(at)[0]
      return (across - SHAPES[0][0]) / (SHAPES[1][0] - SHAPES[0][0])
    }
    const early = gone(TAKING.kept + TAKING.goes / 10)
    const half = gone(TAKING.kept + TAKING.goes / 2)
    expect(early).toBeGreaterThan(0.4)
    expect(half).toBeGreaterThan(0.95)
    expect(half).toBeLessThan(1)
    expect(shape(each)).toEqual([...SHAPES[1]])
  })

  it("comes round to the first shape again after the last", () => {
    const each = TAKING.kept + TAKING.goes
    expect(shape(each * SHAPES.length)).toEqual([...SHAPES[0]])
  })

  it("is never the same shape twice running", () => {
    SHAPES.forEach((one, index) => {
      expect(one).not.toEqual(SHAPES[(index + 1) % SHAPES.length])
    })
  })

  it("stands on the ground, about the middle of it", () => {
    const box = standing(new THREE.Vector3(100, 60, 40), new THREE.Box3())
    expect(box.min.toArray()).toEqual([-50, -30, 0])
    expect(box.max.toArray()).toEqual([50, 30, 40])
  })
})

describe("a first model being opened", () => {
  it("begins with the box as it was, and none of the model", () => {
    const at = openingAt(0)
    expect(at.closed).toBe(0)
    expect(at.risen).toBe(0)
    expect(at.left).toBe(1)
  })

  it("has the box closed on the first of the model before that comes up", () => {
    const at = openingAt(OPENING.closes)
    expect(at.closed).toBe(1)
    expect(at.risen).toBeCloseTo(OPENING.low)
    expect(at.left).toBe(1)
  })

  it("has all of the model there with the box still there, which then goes", () => {
    expect(openingAt(OPENED)).toEqual({ closed: 1, risen: 1, left: 1 })
    expect(openingAt(OPENED + OPENING.goes / 2).left).toBeCloseTo(0.5)
    expect(openingAt(OPENING_OVER).left).toBe(0)
  })

  it("only ever comes up", () => {
    let last = 0
    for (let gone = 0; gone <= OPENING_OVER; gone += 25) {
      const { risen } = openingAt(gone)
      expect(risen).toBeGreaterThanOrEqual(last)
      last = risen
    }
  })

  const from = new THREE.Box3(
    new THREE.Vector3(-50, -30, 0),
    new THREE.Vector3(50, 30, 40)
  )
  const model = new THREE.Box3(
    new THREE.Vector3(100, 100, 10),
    new THREE.Vector3(300, 200, 60)
  )

  it("sets the box off from the shape it had", () => {
    const box = closing(openingAt(0), from, model, new THREE.Box3())
    expect(box.min.toArray()).toEqual(from.min.toArray())
    expect(box.max.toArray()).toEqual(from.max.toArray())
  })

  it("ends with the box round the model, with room to the sides and above", () => {
    const box = closing(openingAt(OPENED), from, model, new THREE.Box3())
    const room = 200 * OPENING.room
    expect(box.min.toArray()).toEqual([100 - room, 100 - room, 10])
    expect(box.max.toArray()).toEqual([300 + room, 200 + room, 60 + room])
  })

  it("is as low as what there is of the model while it closes on it", () => {
    const box = closing(
      openingAt(OPENING.closes),
      from,
      model,
      new THREE.Box3()
    )
    expect(box.max.z).toBeCloseTo(10 + 50 * OPENING.low + 200 * OPENING.room)
  })
})
