// An agent at work, followed, as the view shows it: a pointer of the agent's own that
// goes over the model to what it is at, and across each piece it has made as that is put
// in the view, with a few words beside it that say what it is doing; and at the foot of
// the view, that the agent is being followed, with a way to leave off. Which parts it
// goes to, and what it says, is worked out in following.ts.
import * as React from "react"
import * as THREE from "three"
import { XIcon } from "lucide-react"
import { create } from "zustand"

import { Floating } from "@/components/floating"
import { Button } from "@/components/ui/button"
import { lightAt } from "./arriving"
import { bridge } from "./bridge"
import { paceOf, type Stage } from "./following"

/**
 * Whether the agent is followed: the camera goes to what it has just made, and the cards
 * of the other projects are put away as it begins work (see the sidebar). Left off, the
 * pointer still goes to what is made, and the camera and the cards are the user's alone.
 * It is for as long as the window is up.
 */
export const useFollowing = create<{ on: boolean; set: (on: boolean) => void }>(
  (set) => ({ on: true, set: (on) => set({ on }) })
)

/** What is shown of what the agent has made, a lot at a time: each with the box it fills. */
export type Staged = {
  stages: (Stage & { box: THREE.Box3 })[]
  /** the box all of them fill between them */
  box: THREE.Box3
  /** it is the first model the project has */
  first: boolean
  /** when it came, ms: another for each that comes */
  at: number
}

/**
 * Which lot has been got to, of what is being shown: from the first, on by one as each
 * has had its time, to one past the last, when it is over. `still` is for whoever has
 * asked for less to move: it is over from the first.
 */
export function useStep(staged: Staged | null, still: boolean): number {
  const lots = staged?.stages.length ?? 0
  const [got, setGot] = React.useState({ at: staged?.at ?? null, step: 0 })
  const at = staged?.at ?? null
  // (another has come: it begins again, from the first of its own)
  if (got.at !== at) setGot({ at, step: 0 })
  const step = got.at === at ? got.step : 0
  const under = !still && staged !== null && step < lots
  React.useEffect(() => {
    if (!under) return
    const next = setTimeout(
      () => setGot((was) => (was.at === at ? { at, step: was.step + 1 } : was)),
      paceOf(lots)
    )
    return () => clearTimeout(next)
  }, [under, at, step, lots])
  return still ? lots : step
}

/**
 * How the pointer moves. How long it takes to get most of the way to somewhere else it
 * is to be, s: it sets off gently and slows as it comes in. (Where the place it is at
 * moves, with the view or as what it has hold of does, it is there with it at once.) How far it wanders about the place it
 * is at, px, and how fast, so that it is seen to be at something. And how near the edges
 * of the view it is kept from, px: left and top, and right and bottom, where its words
 * need room.
 */
const FLIGHT = 0.16
const WANDER = { far: 2.5, rate: 0.0011 }
const KEPT_IN = { near: 14, right: 190, bottom: 56 }
/**
 * How it goes across a piece that is being put in the view: up and down as it goes, as
 * a hand does that is drawing something in. How many times up and down, and how far, as
 * a share of how tall the piece is in the view.
 */
const DRAWN = { strokes: 1.5, reach: 0.3 }

const corner = new THREE.Vector3()

/** Where a box is in the view, px: the least and most across and down, or null if nowhere. */
function inView(box: THREE.Box3) {
  let found = false
  const at = {
    left: Infinity,
    top: Infinity,
    right: -Infinity,
    bottom: -Infinity,
  }
  for (let n = 0; n < 8; n++) {
    corner.set(
      n & 1 ? box.max.x : box.min.x,
      n & 2 ? box.max.y : box.min.y,
      n & 4 ? box.max.z : box.min.z
    )
    const seen = bridge.place?.(corner)
    if (!seen) continue
    found = true
    at.left = Math.min(at.left, seen.x)
    at.right = Math.max(at.right, seen.x)
    at.top = Math.min(at.top, seen.y)
    at.bottom = Math.max(at.bottom, seen.y)
  }
  return found ? at : null
}

/**
 * The agent's pointer, over the view: an arrow, and beside it what the agent is doing.
 * It is at `over`, a box in the model's frame, and goes there from wherever it was as
 * that changes; with none given it stays where it last was, or at `rest`, having been
 * nowhere yet. It turns with the model, since it is at a place on it. While the first
 * model a project has is being made, and as it comes up, it has hold of a corner of the
 * box that stands in for it instead, and goes where that goes (see ShapingBox).
 *
 * Where what is in the box is being put in the view (`drawing`: for how long, ms, begun
 * as `since` changes), the pointer goes across it with the light that does it (see
 * Arrival): from where the light comes to it first to where it leaves it, up and down on
 * the way, so that it is the pointer that is seen to draw it in.
 */
export function AgentPointer({
  over,
  drawing,
  since,
  rest,
  says,
}: {
  over: THREE.Box3 | null
  drawing: number | null
  since: number
  rest: THREE.Vector3
  says: string
}) {
  const layer = React.useRef<HTMLDivElement>(null)
  const pointer = React.useRef<HTMLDivElement>(null)
  // what it is at, in the model's frame: the last it was given, and when it began on it
  const goal = React.useRef<{
    box: THREE.Box3 | null
    drawing: number | null
    began: number
    at: THREE.Vector3
  }>({ box: null, drawing: null, began: 0, at: rest })
  React.useEffect(() => {
    if (!over) return
    goal.current = {
      box: over,
      drawing,
      began: performance.now(),
      at: over.getCenter(new THREE.Vector3()),
    }
    // (another lot of the same parts, come again, is begun on again)
  }, [over, drawing, since])
  const still = React.useMemo(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    []
  )

  React.useEffect(() => {
    // Where it is in the view, px; nowhere, before it is first put. That is where it is
    // to be, and how far it still is from there, having been somewhere else: which is
    // what comes to nothing by degrees, and how fast it is doing so.
    let here: { x: number; y: number } | null = null
    const off = { x: 0, y: 0 }
    const speed = { x: 0, y: 0 }
    // which thing it was last at: another, and it has the way from the one to go
    let was: number | null = null
    let last = performance.now()
    let frame = 0
    /** Where it is to be this instant, px: across what it is drawing, or at the middle of it. */
    const aim = (now: number) => {
      const { box, drawing: lasts, began, at } = goal.current
      const seen = box && lasts !== null && !still ? inView(box) : null
      if (!seen || lasts === null) return bridge.place?.(at) ?? null
      // as far across it as the light has got, from short of it to past it
      const { front } = lightAt((now - began) / lasts)
      const across = THREE.MathUtils.clamp(front, 0, 1)
      const tall = seen.bottom - seen.top
      return {
        x: THREE.MathUtils.lerp(seen.left, seen.right, across),
        y:
          (seen.top + seen.bottom) / 2 +
          Math.sin(across * Math.PI * 2 * DRAWN.strokes) * tall * DRAWN.reach,
      }
    }
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      const view = layer.current
      const arrow = pointer.current
      // (what it has hold of comes before what it was last sent to)
      const held = bridge.held
      const found = held ? (bridge.place?.(held) ?? null) : aim(now)
      if (!view || !arrow || !found) return
      const at = held ? HELD : goal.current.began
      const to = {
        x: THREE.MathUtils.clamp(
          found.x,
          KEPT_IN.near,
          Math.max(KEPT_IN.near, view.clientWidth - KEPT_IN.right)
        ),
        y: THREE.MathUtils.clamp(
          found.y,
          KEPT_IN.near,
          Math.max(KEPT_IN.near, view.clientHeight - KEPT_IN.bottom)
        ),
      }
      if (!here || still) {
        here = to
        off.x = off.y = speed.x = speed.y = 0
      } else {
        // sent somewhere else, it is as far from there as it is from where it was
        if (at !== was) {
          off.x = here.x - to.x
          off.y = here.y - to.y
        }
        // (and that comes to nothing as by a spring that never overshoots)
        const pull = 2 / FLIGHT
        const eased = pull * dt
        const drag = 1 / (1 + eased + 0.48 * eased ** 2 + 0.235 * eased ** 3)
        for (const axis of ["x", "y"] as const) {
          const carried = (speed[axis] + pull * off[axis]) * dt
          speed[axis] = (speed[axis] - pull * carried) * drag
          off[axis] = (off[axis] + carried) * drag
        }
        here = { x: to.x + off.x, y: to.y + off.y }
      }
      was = at
      const wander = still
        ? { x: 0, y: 0 }
        : {
            x: Math.sin(now * WANDER.rate) * WANDER.far,
            y: Math.cos(now * WANDER.rate * 0.77) * WANDER.far,
          }
      arrow.style.transform = `translate(${here.x + wander.x}px, ${here.y + wander.y}px)`
      arrow.style.visibility = "visible"
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [still])

  return (
    <div
      ref={layer}
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden
    >
      <div
        ref={pointer}
        className="absolute top-0 left-0 animate-in duration-300 fade-in"
        style={{ visibility: "hidden" }}
      >
        {/* the arrow's tip is the place pointed at */}
        <svg
          width="18"
          height="20"
          viewBox="0 0 18 20"
          className="absolute top-0 left-0 drop-shadow-sm"
        >
          <path
            d={ARROW}
            className="fill-attention stroke-background"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
        <div
          className="absolute top-4.5 left-3.5 max-w-64 truncate rounded-full bg-attention px-2.5 py-1 text-xs font-medium whitespace-nowrap shadow-md ring-1 ring-background/40"
          style={{ color: ON_ATTENTION }}
        >
          <span key={says} className="animate-in duration-200 fade-in">
            {says}
          </span>
        </div>
      </div>
    </div>
  )
}

/** What it is at, where that is what it has hold of: nothing it was ever sent to. */
const HELD = -1

/** The pointer's arrow, its tip at the top left of a box of 18 by 20. */
const ARROW = "M1.6 1.4 L15.6 8.3 L9.4 10.3 L6.5 16.8 Z"

/** What is written on the working colour: dark on a light one, and light on a dark. */
const ON_ATTENTION =
  "oklch(from var(--attention) clamp(0.16, calc((0.7 - l) * 1000), 0.99) 0.02 h)"

/**
 * At the foot of the view, with what else floats there, while an agent is at work on
 * the model in it: that the agent is followed, with a way to leave off; or, once it is
 * not, a way to follow it again.
 */
export function Following() {
  const on = useFollowing((s) => s.on)
  const set = useFollowing((s) => s.set)
  if (!on)
    return (
      <Floating className="pointer-events-auto p-1">
        <Button
          size="sm"
          variant="ghost"
          className="rounded-full px-3.5"
          onClick={() => set(true)}
        >
          Follow agent
        </Button>
      </Floating>
    )
  return (
    <Floating className="pointer-events-auto flex items-center gap-2 py-1 pr-1 pl-3.5">
      {/* the agent's pointer in small: what it is that is followed */}
      <svg width="13" height="14" viewBox="0 0 18 20" className="shrink-0">
        <path d={ARROW} className="fill-attention" />
      </svg>
      <span className="font-medium">Following agent</span>
      <Button
        size="icon-sm"
        variant="ghost"
        className="shrink-0 rounded-full"
        title="Stop following"
        onClick={() => set(false)}
      >
        <XIcon className="size-3.5" />
        <span className="sr-only">Stop following</span>
      </Button>
    </Floating>
  )
}
