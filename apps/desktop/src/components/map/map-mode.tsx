// The project map: the thing at its highest level, as cards joined by lines (see
// shared/map-format.ts), on plain ground. Each card says at its head what kind it is, on
// a strip of grey: a project's model, with the version of the project its folder
// holds; the circuit boards that go in the model; and the firmware that runs on each
// board, with the firmware's own version. Projects that connect, such as a speaker and
// the mic that plugs into it, are joined board to board, with a few words of how.
//
// It has the view's place, as the inspiration board does, and moves as that does: fingers
// across a trackpad or a drag move over it, a pinch or a wheel zooms on the place under
// the pointer, and a double click on the ground shows all of it. A click on the model
// goes back to it, and one on a board opens it in PCB mode; on another project's card,
// that project is opened, on its map. Each firmware has a Flash button, there whether or
// not a board is plugged in: the agent finds the board, a new one never written to as
// well, and writes the firmware to it.
//
// It is read again as the projects change, and every few seconds while it is up: what
// the agent does to firmware says nothing to the app until it is read.
import * as React from "react"
import { Dialog } from "@base-ui/react/dialog"
import { cn } from "cn"
import {
  BluetoothIcon,
  ArrowUpRightIcon,
  BoxIcon,
  CableIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CpuIcon,
  EyeOffIcon,
  GitMergeIcon,
  LinkIcon,
  ListIcon,
  PuzzleIcon,
  RadioIcon,
  Trash2Icon,
  UsbIcon,
  WifiIcon,
} from "lucide-react"

import type { BoardSummary, ConversationSummary, ThreadItem } from "@shared/api"
import {
  connections,
  firmwareKey,
  chipSaid,
  ignoreKey,
  seenBy,
  usbKind,
  usbName,
  type Connection,
  type Seen,
} from "@shared/devices-format"
import { draftOf } from "@shared/firmware-format"
import { SecretsDialog } from "@/components/map/secrets-dialog"
import {
  boardAsks,
  boardSays,
  CARD,
  discardsTo,
  firmwareAtWork,
  firmwareCards,
  firmwareTag,
  flashChoices,
  laidOut,
  routes,
  nodeId,
  type FirmwareLine,
  type FlashChoice,
  type MapEdge,
  type MapFirmware,
  type MapLayout,
  type MapNode,
  type MapNodeKind,
  type MapProject,
  type ProjectMap,
  type Via,
} from "@shared/map-format"
import { BoardIcon } from "@/components/icons"
import { BenchAllow, BenchCard, SCROLLS } from "@/components/map/bench-card"
import { UnfinishedBadge } from "@/components/pcb/board-steps"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { boardAtWork } from "@/components/pcb/boards"
import { useBoardPictures } from "@/components/pcb/pictures"
import { flatZoom, PINCH } from "@/components/viewport/rig"
import {
  fitting,
  zoomedOn,
  type Camera,
  type Edges,
} from "@/components/inspiration/layout"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { aboutTurn, type About } from "@/lib/about"
import { usePlugged } from "@/lib/devices"
import {
  flashingStill,
  flashKey,
  useFlashing,
  type Flashing,
} from "@/lib/flashing"
import { listenToBench, useBench } from "@/lib/bench"
import { useMap } from "@/lib/map"
import { usePreferences } from "@/lib/preferences"
import { scrollSource } from "@/lib/scroll"
import { useStore } from "@/lib/store"
import { ago, useNow } from "@/lib/time"
import { useModelPicture } from "./model-picture"

/** What floats over the map, kept clear: its title, the buttons down the right. */
const EDGES: Edges = { top: 64, right: 72, bottom: 72, left: 24 }
/** The ground the map is drawn on, plain: what a link's symbol stands on too. */
const GROUND = "bg-(--map-ground)"
/** How often it is read again while it is up, ms. */
const READ_EVERY_MS = 4000
/** How far a press has to go, in pixels, before it is a drag and no longer a click. */
const DRAG_FROM = 4
/** How long the camera takes to show all of it, ms. */
const GLIDE_MS = 520
/**
 * How near it can be looked at, and how far: no project has so much on its map that it
 * needs to be seen from far off, nor so little in a card that it needs to be blown up.
 */
const ZOOM = { least: 0.5, most: 1.5 }

/** How each project's map was last looked at, for it to be looked at so again. */
const cameras = new Map<string, Camera>()
const still = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches
const glidingAt = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t))

/** What reads the map again, where it is up: for what was just changed to show at once. */
const rereads = new Set<() => void>()
const rereadMap = () => rereads.forEach((read) => read())

/** The map of a project's group, read as it changes. Null until it has been read. */
function useProjectMap(projectId: string): ProjectMap | null {
  const [map, setMap] = React.useState<{
    of: string
    map: ProjectMap | null
  } | null>(null)
  // (the projects as listed change with every turn, a board built, a version turned to)
  const projects = useStore((state) => state.projects)
  React.useEffect(() => {
    let stopped = false
    const read = () =>
      void window.cad.map.read(projectId).then((read) => {
        if (stopped) return
        setMap((was) =>
          was?.of === projectId &&
          JSON.stringify(was.map) === JSON.stringify(read)
            ? was
            : { of: projectId, map: read }
        )
      })
    read()
    rereads.add(read)
    const timer = setInterval(read, READ_EVERY_MS)
    return () => {
      stopped = true
      rereads.delete(read)
      clearInterval(timer)
    }
  }, [projectId, projects])
  return map?.of === projectId ? map.map : null
}

/** The map, while it is read, and once it is. */
export function MapMode({ projectId }: { projectId: string }) {
  const map = useProjectMap(projectId)
  return (
    <div
      className={cn(
        "absolute inset-0 animate-in overflow-hidden duration-300 fade-in motion-reduce:animate-none",
        GROUND
      )}
    >
      {map && <Drawn projectId={projectId} map={map} />}
      <Title group={map?.group ?? null} />
    </div>
  )
}

/** What it is, at the top: and the group's name, where the project is one of several. */
function Title({ group }: { group: string | null }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center">
      <div className="flex max-w-[50%] items-center gap-2 text-sm select-none">
        <span className="truncate font-medium">Project Map</span>
        {group && <span className="truncate text-foreground/45">{group}</span>}
      </div>
    </div>
  )
}

function Drawn({ projectId, map }: { projectId: string; map: ProjectMap }) {
  // the boards plugged in, watched while there is firmware for one to be the board of
  const boards = usePlugged(
    map.projects.some((project) => project.firmware.length > 0)
  )
  const plugged = React.useMemo(() => connections(map, boards), [map, boards])
  const layout = React.useMemo(() => laidOut(map, plugged), [map, plugged])
  // what a test's run says comes in while the map is up; a run going when it is put
  // away is stopped, its card gone
  React.useEffect(() => {
    const off = listenToBench()
    return () => {
      off()
      for (const [key, run] of Object.entries(useBench.getState().runs)) {
        if (run.end) continue
        const [project, firmware] = key.split("\n")
        useBench.getState().stop(project, firmware)
      }
    }
  }, [])
  const stage = React.useRef<HTMLDivElement>(null)
  const world = React.useRef<HTMLDivElement>(null)
  const view = React.useRef({ width: 0, height: 0 })
  const camera = React.useRef<Camera | null>(cameras.get(projectId) ?? null)
  const gliding = React.useRef(0)

  const show = React.useCallback(() => {
    const at = camera.current
    if (!world.current || !stage.current || !at) return
    const { width, height } = view.current
    const dx = width / 2 - at.x * at.zoom
    const dy = height / 2 - at.y * at.zoom
    world.current.style.transform = `translate(${dx}px, ${dy}px) scale(${at.zoom})`
  }, [])
  const put = React.useCallback(
    (to: Camera) => {
      cancelAnimationFrame(gliding.current)
      camera.current = to
      cameras.set(projectId, to)
      show()
    },
    [projectId, show]
  )
  const glide = React.useCallback(
    (to: Camera) => {
      const from = camera.current
      if (!from || still()) return put(to)
      cancelAnimationFrame(gliding.current)
      const began = performance.now()
      const step = () => {
        const t = Math.min(1, (performance.now() - began) / GLIDE_MS)
        const eased = glidingAt(t)
        camera.current = {
          x: from.x + (to.x - from.x) * eased,
          y: from.y + (to.y - from.y) * eased,
          zoom: from.zoom * (to.zoom / from.zoom) ** eased,
        }
        cameras.set(projectId, camera.current)
        show()
        if (t < 1) gliding.current = requestAnimationFrame(step)
      }
      gliding.current = requestAnimationFrame(step)
    },
    [projectId, put, show]
  )
  // (a glide under way stops with the map)
  React.useEffect(() => () => cancelAnimationFrame(gliding.current), [])
  /** The camera that shows all of it. */
  const whole = React.useCallback(
    (): Camera =>
      fitting(
        // (by its middle)
        {
          x: layout.box.x + layout.box.width / 2,
          y: layout.box.y + layout.box.height / 2,
          w: layout.box.width,
          h: layout.box.height,
        },
        view.current,
        EDGES,
        0.92,
        1,
        ZOOM
      ),
    [layout]
  )
  const wholeNow = React.useRef(whole)
  React.useLayoutEffect(() => {
    wholeNow.current = whole
  }, [whole])
  // a board plugged in has a card of its own, off to the right: all of it is shown, for
  // the card to be seen as it comes
  const devices = layout.nodes.filter(
    (node) => node.kind === "device" || node.kind === "bench"
  ).length
  const shown = React.useRef(devices)
  React.useEffect(() => {
    if (devices > shown.current) glide(wholeNow.current())
    shown.current = devices
  }, [devices, glide])

  React.useLayoutEffect(() => {
    const on = stage.current
    if (!on) return
    const sized = () => {
      const { width, height } = on.getBoundingClientRect()
      view.current = { width, height }
      if (!camera.current && width > 0) put(wholeNow.current())
      else show()
    }
    sized()
    const observer = new ResizeObserver(sized)
    observer.observe(on)
    return () => observer.disconnect()
  }, [put, show])

  // The toolbar's Show all
  React.useEffect(() => {
    useMap.setState({ showAll: () => glide(wholeNow.current()) })
    return () => useMap.setState({ showAll: null })
  }, [glide])

  // fingers move over it; a pinch, or a wheel, zooms on the place under the pointer: as
  // the inspiration board does
  React.useEffect(() => {
    const on = stage.current
    if (!on) return
    const source = scrollSource()
    const wheel = (event: WheelEvent) => {
      // (what scrolls itself in a card, a test's run, is scrolled: unless pinched)
      if (
        !event.ctrlKey &&
        (event.target as HTMLElement).closest?.(`[${SCROLLS}]`)
      )
        return
      event.preventDefault()
      const at = camera.current
      if (!at) return
      const { scrolling, wheelReversed, zoomSpeed } = usePreferences.getState()
      const from =
        scrolling === "auto"
          ? source(event, performance.now())
          : scrolling === "trackpad"
            ? "fingers"
            : "wheel"
      if (!event.ctrlKey && from === "fingers")
        return put({
          ...at,
          x: at.x + event.deltaX / at.zoom,
          y: at.y + event.deltaY / at.zoom,
        })
      const lines = event.deltaMode === 1 ? 10 : 1
      const way = !event.ctrlKey && wheelReversed ? -1 : 1
      const box = on.getBoundingClientRect()
      put(
        zoomedOn(
          at,
          view.current,
          flatZoom(
            event.deltaY * lines * (event.ctrlKey ? PINCH : 1) * way,
            zoomSpeed
          ),
          event.clientX - box.left,
          event.clientY - box.top,
          ZOOM
        )
      )
    }
    on.addEventListener("wheel", wheel, { passive: false })
    return () => on.removeEventListener("wheel", wheel)
  }, [put])

  // a drag anywhere moves over it, a card's too: a press that goes nowhere is a click
  const pressed = React.useRef<{
    x: number
    y: number
    from: Camera
    moved: boolean
  } | null>(null)
  const down = (event: React.PointerEvent) => {
    if (event.button > 2 || !camera.current) return
    if ((event.target as HTMLElement).closest(`button, [${SCROLLS}]`)) return
    pressed.current = {
      x: event.clientX,
      y: event.clientY,
      from: camera.current,
      moved: false,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const move = (event: React.PointerEvent) => {
    const press = pressed.current
    if (!press) return
    const dx = event.clientX - press.x
    const dy = event.clientY - press.y
    if (!press.moved && Math.hypot(dx, dy) < DRAG_FROM) return
    press.moved = true
    put({
      ...press.from,
      x: press.from.x - dx / press.from.zoom,
      y: press.from.y - dy / press.from.zoom,
    })
  }
  const up = (event: React.PointerEvent) => {
    const press = pressed.current
    pressed.current = null
    if (!press || press.moved || event.button !== 0) return
    // what is under the pointer: the press held it, so the event says the map was let go
    const under = document.elementFromPoint(event.clientX, event.clientY)
    const card = under?.closest<HTMLElement>("[data-node]")
    if (card) open(card.dataset.node ?? null)
  }

  const setView = useStore((state) => state.setView)
  const activate = useStore((state) => state.activate)
  /** Go to what was clicked: the model, a board in PCB mode, or another project's map. */
  const open = (node: string | null) => {
    const laid = layout.nodes.find((one) => one.id === node)
    const project = laid?.project
    if (!project || laid.kind === "firmware" || laid.kind === "draft") return
    if (project !== projectId) {
      activate(project)
      setView({ map: true })
      return
    }
    if (!laid) return
    if (laid.kind === "model") setView({ map: false })
    else if (laid.kind === "board")
      setView({ board: laid.id.slice(nodeId(project, "board").length) })
  }

  return (
    <div
      ref={stage}
      className="absolute inset-0 touch-none select-none"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => (pressed.current = null)}
      onContextMenu={(event) => event.preventDefault()}
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest("[data-node], button")) return
        glide(wholeNow.current())
      }}
    >
      <div ref={world} className="absolute top-0 left-0 origin-top-left">
        <World map={map} layout={layout} plugged={plugged} />
      </div>
      <BenchAllow />
      {map.projects.length === 1 &&
        map.projects[0].boards.length === 0 &&
        map.projects[0].firmware.length === 0 && (
          <p className="pointer-events-none absolute inset-x-0 bottom-8 text-center text-sm text-muted-foreground">
            Ask your agent to add a circuit board or firmware
          </p>
        )}
    </div>
  )
}

/** Stable while a project has no conversations. */
const NONE: ConversationSummary[] = []

/**
 * The cards of a project an agent is at work on just now, by their ids. A board it is
 * building, making in detail, or has written or built in the turn under way; a firmware
 * worked on in that turn, or asked to be written to a board with its Flash, for as long
 * as the turn goes on (the card of its code as it is: its draft's, where it has one);
 * its Test card too, where its tests were written in that turn; the board or firmware a
 * turn is about, from what was asked for in it and what the agent has done since
 * (`about`, see lib/about.ts), before any of it is changed; and otherwise the model,
 * for as long as a turn is under way: what it is about, where it is about neither.
 */
function atWork(
  project: MapProject,
  conversations: readonly ConversationSummary[],
  asked: Readonly<Record<string, Flashing>>,
  about: readonly About[],
  now: number
): Set<string> {
  const ids = new Set<string>()
  for (const one of about)
    if (one.kind === "board" && project.boards.some((b) => b.id === one.name))
      ids.add(nodeId(project.id, "board", one.name))
  const jobs = conversations.flatMap((one) => (one.job ? [one.job.board] : []))
  for (const board of project.boards)
    if (board.building !== null || jobs.includes(board.id))
      ids.add(nodeId(project.id, "board", board.id))
  const at = boardAtWork(project.boards, conversations, now)
  if (at) ids.add(nodeId(project.id, "board", at.id))
  const turns = conversations.flatMap((one) =>
    one.status !== "idle" && one.since !== null ? [one.since] : []
  )
  const began = turns.length > 0 ? Math.min(...turns) : null
  const touched = firmwareAtWork(project.firmware, began)
  for (const firmware of project.firmware) {
    const worked = touched.includes(firmware.name)
    const flashing = flashingStill(
      asked[flashKey(project.id, firmware.name)],
      conversations,
      now
    )
    const meant = about.some(
      (one) => one.kind === "firmware" && one.name === firmware.name
    )
    if (!worked && !flashing && !meant) continue
    const board =
      project.boards.find((one) => one.id === firmware.board) ?? null
    const card = firmwareCards(firmware, board).at(-1)
    if (card) ids.add(nodeId(project.id, card.kind, firmware.name))
    // (and its Test card, where what was written in the turn was its tests)
    if (
      began !== null &&
      firmware.benchTouched !== null &&
      firmware.benchTouched >= began
    )
      ids.add(nodeId(project.id, "bench", firmware.name))
  }
  if (began !== null && ids.size === 0) ids.add(nodeId(project.id, "model"))
  return ids
}

/**
 * All that is on the map: the cards of each project and the lines between them, with
 * the cards an agent is at work on just now known to both (a card has a light go across
 * it, and the line from a firmware to the board plugged in has one go along it).
 */
function World({
  map,
  layout,
  plugged,
}: {
  map: ProjectMap
  layout: MapLayout
  plugged: Map<string, Connection>
}) {
  const listed = useStore((state) => state.projects)
  const asked = useFlashing((state) => state.asked)
  const end = useFlashing((state) => state.end)
  const talks = (project: MapProject) =>
    listed.find((one) => one.id === project.id)?.conversations ?? NONE
  // (looked at again every second while anything is going on: what an agent was at
  // stops being so a while after the last sign of it)
  const busy =
    Object.keys(asked).length > 0 ||
    map.projects.some(
      (project) =>
        talks(project).some(
          (one) => one.status !== "idle" || one.job !== null
        ) || project.boards.some((board) => board.building !== null)
    )
  const now = useNow(busy ? 1000 : 60_000)
  // what each turn under way is about, by project: told from what is said and done in
  // its conversation, and read as one line, for the map to be drawn again only when
  // that changes and not at every word the agent says
  const abouts = useStore(
    React.useCallback(
      (state: {
        projects: typeof listed
        items: Record<string, ThreadItem[]>
      }) =>
        JSON.stringify(
          map.projects.map((project) =>
            (
              state.projects.find((one) => one.id === project.id)
                ?.conversations ?? NONE
            ).flatMap((one) => {
              if (one.status === "idle") return []
              const about = aboutTurn(state.items[one.id] ?? [], project)
              return about ? [about] : []
            })
          )
        ),
      [map]
    )
  )
  const about = React.useMemo(() => JSON.parse(abouts) as About[][], [abouts])
  const working = new Set(
    map.projects.flatMap((project, at) => [
      ...atWork(project, talks(project), asked, about[at] ?? [], now),
    ])
  )
  // the drafts the agent was asked to release with their Merge, while it is at that
  const merging = new Set(
    map.projects.flatMap((project) =>
      project.firmware.flatMap((firmware) => {
        const one = asked[flashKey(project.id, firmware.name)]
        return one?.what === "merge" && flashingStill(one, talks(project), now)
          ? [nodeId(project.id, "draft", firmware.name)]
          : []
      })
    )
  )
  // what a Flash asked for is forgotten once the turn it began is over
  React.useEffect(() => {
    for (const project of map.projects)
      for (const firmware of project.firmware) {
        const key = flashKey(project.id, firmware.name)
        const conversations =
          listed.find((one) => one.id === project.id)?.conversations ?? NONE
        if (asked[key] && !flashingStill(asked[key], conversations, now))
          end(key)
      }
  }, [map, listed, asked, now, end])
  return (
    <>
      {map.projects.map((project) => (
        <Cards
          key={project.id}
          project={project}
          layout={layout}
          plugged={plugged}
          working={working}
          flashing={(firmware) => {
            const one = asked[flashKey(project.id, firmware)]
            return flashingStill(one, talks(project), now) ? one : undefined
          }}
        />
      ))}
      <Lines layout={layout} working={working} merging={merging} />
    </>
  )
}

/** One project's cards: its model, its boards and their firmware. */
function Cards({
  project,
  layout,
  plugged,
  working,
  flashing,
}: {
  project: MapProject
  layout: MapLayout
  plugged: Map<string, Connection>
  working: Set<string>
  /** what a firmware's Flash asked for, while that is still being done */
  flashing: (firmware: string) => Flashing | undefined
}) {
  const pictures = useBoardPictures(project.id, project.boards)
  return layout.nodes
    .filter((node) => node.project === project.id)
    .map((node) => (
      <Card
        key={node.id}
        node={node}
        project={project}
        pictures={pictures}
        working={working.has(node.id)}
        plugged={plugged}
        flashing={flashing}
      />
    ))
}

/** What each kind of card is called at its head, and its symbol there. */
const KIND: Record<MapNodeKind, { label: string; icon: React.ReactNode }> = {
  model: { label: "Model", icon: <BoxIcon /> },
  board: { label: "Board", icon: <BoardIcon /> },
  firmware: { label: "Firmware", icon: <CpuIcon /> },
  draft: { label: "Firmware draft", icon: <CpuIcon /> },
  device: { label: "Device", icon: null },
  bench: { label: "Test", icon: null },
}
/**
 * A card's head, the same on every kind: a strip of grey a little off the card's own
 * colour (`--head`: near black in the dark, near white in the light), under words and a
 * symbol that stand out on it (`--head-words`). While the pointer is on the card, the
 * strip is a little further off: lighter in the dark, darker in the light. A theme can
 * colour each kind's (see src/index.css).
 */
const HEAD = "map-head"
/**
 * And a draft's: in orange, for it to be told at a glance from the release beside it. A
 * dark orange strip under orange words in the dark, a pale one under dark orange words
 * in the light.
 */
const HEAD_DRAFT = "map-head-draft"
/**
 * And a device's: in dark green, the plugged-in board told at a glance from the cards of
 * what is designed. A dark green strip in the dark, a pale one in the light, under words
 * in the theme's green.
 */
const HEAD_DEVICE = "map-head-device"
/**
 * A head with a discard bin in it, while the pointer is on the bin or what it opens is
 * open: dark red, under the words and the bin in the red of what cannot be undone.
 */
const HEAD_DISCARDING =
  "has-[[data-discard]:hover]:[--head:#fee2e2] has-[[data-discard][data-popup-open]]:[--head:#fee2e2] has-[[data-discard]:hover]:[--head-words:var(--destructive)] has-[[data-discard][data-popup-open]]:[--head-words:var(--destructive)] dark:has-[[data-discard]:hover]:[--head:#3a0610] dark:has-[[data-discard][data-popup-open]]:[--head:#3a0610]"

/** A pill in a card: a version, a revision. */
function Tag({
  children,
  title,
  className,
}: {
  children: React.ReactNode
  title?: string
  className?: string
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-foreground/8 px-2.5 text-xs font-medium tabular-nums dark:bg-[#232323]",
        className
      )}
    >
      {children}
    </span>
  )
}

/**
 * A row of a card that says one thing of it: what it is on the left (`NAMED`, quieter),
 * and how it stands on the right. Small, for what is said to fit the card.
 */
const ROW =
  "flex shrink-0 items-center justify-between gap-2 border-foreground/10 px-3.5 text-[13px] dark:border-[#232323]"
const NAMED = "shrink-0 text-foreground/55"

/** What a card asks the agent with, in the user's name: a button the width of the card. */
const ASK =
  "inline-flex h-9 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-foreground/10 bg-foreground/5 text-[13px] font-medium outline-none transition-colors select-none hover:bg-foreground/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:border-[#2b2b2b] dark:bg-[#1e1e1e] dark:hover:bg-[#2a2a2a] [&_svg]:size-3.5 [&_svg]:shrink-0"

/**
 * One card: the model, a board, or a firmware (its release, or its draft), with what
 * kind it is at its head. While an agent is at work on what it is of, a faint light goes
 * across it, over and over.
 */
function Card({
  node,
  project,
  pictures,
  working,
  plugged,
  flashing,
}: {
  node: MapNode
  project: MapProject
  pictures: Record<string, string>
  working: boolean
  plugged: Map<string, Connection>
  flashing: (firmware: string) => Flashing | undefined
}) {
  const name = node.id.slice(nodeId(project.id, node.kind).length)
  const board =
    node.kind === "board"
      ? project.boards.find((one) => one.id === name)
      : undefined
  const runs = node.kind === "firmware" || node.kind === "draft"
  const firmware =
    runs || node.kind === "device" || node.kind === "bench"
      ? project.firmware.find((one) => one.name === name)
      : undefined
  const on = firmware
    ? (project.boards.find((one) => one.id === firmware.board) ?? null)
    : null
  // (a firmware's cards go nowhere, of this project or another: what is done with them is
  // done with their buttons)
  const opens =
    !runs && node.kind !== "bench" && (!project.here || node.kind !== "device")
  const kind = KIND[node.kind]
  const discardDraft = useStore((state) => state.discardDraft)
  // what its Flash (or its Merge) waits on, where it waits: that button pressed, and the
  // agent not done with it yet (this card's, or the only one there is now, where the
  // firmware's cards have changed since); or the agent at work on it, however it was
  // asked: in the conversation, say
  const busy = ((): Busy => {
    if (!firmware || !runs) return null
    const asked = flashing(firmware.name)
    if (
      asked &&
      (asked.draft === (node.kind === "draft") ||
        firmwareCards(firmware, on).length === 1)
    )
      return asked.what === "merge" && node.kind === "draft"
        ? "merging"
        : asked.what === "merge"
          ? "working"
          : "flashing"
    return working ? "working" : null
  })()
  // a draft is given up from its head, where there is a release to go back to (not
  // while the agent is at it: nothing else is to be asked of the firmware meanwhile)
  const back =
    node.kind === "draft" && firmware && !busy ? discardsTo(firmware) : null
  // a board beside a firmware that nothing says is its can be said to be none of the
  // project's, from its head
  const connection = firmware
    ? plugged.get(firmwareKey(project.id, firmware.name))
    : undefined
  const loose =
    node.kind === "device" &&
    (connection?.state === "unknown" || connection?.state === "checking")
      ? seenBy(connection).at(0)
      : undefined
  return (
    <div
      data-node={node.id}
      className={cn(
        "absolute flex flex-col overflow-hidden rounded-[10px] bg-(--map-card) text-foreground shadow-sm ring-1 ring-foreground/10 dark:ring-transparent",
        opens &&
          "cursor-pointer hover:ring-foreground/20 dark:hover:ring-foreground/10",
        node.kind === "draft"
          ? HEAD_DRAFT
          : node.kind === "device" || node.kind === "bench"
            ? HEAD_DEVICE
            : HEAD,
        working && "at-work"
      )}
      style={{
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
      }}
    >
      {/* what kind it is: a firmware's own name, where the pointer is on it */}
      <div
        title={firmware?.name}
        className={cn(
          "flex shrink-0 items-center justify-between px-3.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none [&_svg]:size-3.5",
          back && HEAD_DISCARDING
        )}
        style={{
          height: CARD.head,
          color: "var(--head-words)",
          background: "var(--head)",
        }}
      >
        {kind.label}
        {back && firmware ? (
          <Discard
            onDiscard={() =>
              discardDraft(project.id, firmware.name, firmware.board, back)
            }
            back={back}
          />
        ) : loose ? (
          <IgnoreBoard projectId={project.id} board={loose} />
        ) : (
          kind.icon
        )}
      </div>
      {node.kind === "model" ? (
        <ModelCard project={project} />
      ) : board ? (
        <BoardCard
          board={board}
          picture={pictures[board.id]}
          project={project}
          connected={project.firmware.some(
            (one) =>
              one.board === board.id &&
              plugged.get(firmwareKey(project.id, one.name))?.state ===
                "connected"
          )}
        />
      ) : node.kind === "device" ? (
        <DeviceCard
          firmware={firmware}
          connection={
            (firmware && plugged.get(firmwareKey(project.id, firmware.name))) ||
            UNPLUGGED
          }
        />
      ) : node.kind === "bench" ? (
        firmware && (
          <BenchCard
            projectId={project.id}
            firmware={firmware.name}
            tests={firmware.bench}
            port={testedPort(
              plugged.get(firmwareKey(project.id, firmware.name)) ?? UNPLUGGED
            )}
          />
        )
      ) : firmware ? (
        <FirmwareCard
          firmware={firmware}
          project={project}
          board={on}
          draft={node.kind === "draft"}
          busy={busy}
          connection={
            plugged.get(firmwareKey(project.id, firmware.name)) ?? UNPLUGGED
          }
          lines={
            firmwareCards(firmware, on).find((one) => one.kind === node.kind)
              ?.lines ?? []
          }
        />
      ) : null}
    </div>
  )
}

/**
 * What a model's card and a board's have under their head: a tag in the corner, a
 * picture, and under it the name, in the same place on every card. What a card has more
 * goes under the name, and the card is as much taller.
 */
function Pictured({
  tag,
  picture,
  blank,
  name,
  faint = false,
  children,
}: {
  tag?: React.ReactNode
  picture: string | undefined
  /** what stands in for the picture, where there is none yet */
  blank: React.ReactNode
  name: string
  faint?: boolean
  children?: React.ReactNode
}) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col items-center px-3.5">
      {tag && (
        <div className="absolute top-5 right-5 z-10 flex gap-1.5">{tag}</div>
      )}
      {/* all of it, not cropped: as the view opens on a model, as a board is listed; a
          square, the tag over its corner */}
      <div className="mt-3.5 mb-1 flex aspect-square w-full shrink-0 items-center justify-center">
        {picture ? (
          <img
            src={picture}
            alt=""
            draggable={false}
            className="size-4/5 object-contain"
          />
        ) : (
          <span className="text-foreground/30 [&_svg]:size-7">{blank}</span>
        )}
      </div>
      <span
        className={cn(
          "h-5 max-w-full truncate text-sm leading-5 font-medium",
          faint && "text-foreground/45"
        )}
      >
        {name}
      </span>
      {children}
    </div>
  )
}

/** The model: the version of the project its folder holds, its picture, and its name. */
function ModelCard({ project }: { project: MapProject }) {
  const listed = useStore((state) =>
    state.projects.find((one) => one.id === project.id)
  )
  const picture = useModelPicture(listed)
  return (
    <Pictured
      tag={project.version && <Tag>{project.version}</Tag>}
      picture={picture ?? undefined}
      blank={<BoxIcon />}
      name={project.model ?? "No model yet"}
      faint={!project.model}
    />
  )
}

/**
 * A board: its revision, its picture and its name, and what is to be done about it, if
 * anything. A board built as it is says nothing more: it is ready. One changed since it
 * was built has Rebuild, and one never built has Build, each asking the agent in your
 * name; while it builds it says how far it has got. One only roughed out so far has the
 * tag the boards' panel gives it.
 */
function BoardCard({
  board,
  picture,
  project,
  connected,
}: {
  board: BoardSummary
  picture: string | undefined
  project: MapProject
  /** it is plugged into this computer: the board of a firmware that runs on it is */
  connected: boolean
}) {
  const { rebuildBoard, buildBoard, activate, setView } = useStore.getState()
  /** Ask about the board where it is: in its own project, on its map, where that is another. */
  const asking = (how: typeof rebuildBoard) => () => {
    if (!project.here) {
      activate(project.id)
      setView({ map: true })
    }
    how(project.id, board.id)
  }
  const asks = boardAsks(board)
  const says = boardSays(board)
  return (
    <Pictured
      tag={
        (connected || board.revision) && (
          <>
            {connected && (
              <Tag title="Plugged into this computer">
                <Lit />
                Connected
              </Tag>
            )}
            {board.revision && <Tag>Rev {board.revision}</Tag>}
          </>
        )
      }
      picture={picture}
      blank={<BoardIcon />}
      name={board.name}
    >
      {asks ? (
        // under a line from edge to edge of the card, as a firmware's rows are parted
        <div className="-mx-3.5 mt-3 self-stretch border-t border-foreground/10 px-3.5 pt-3 dark:border-[#232323]">
          <button
            type="button"
            className={cn(ASK, "w-full")}
            title={
              asks === "rebuild"
                ? "It has changed since it was built: have your agent build it again, for its 3D model and Gerbers to be of it as it is"
                : "Its circuit is written, but it has not been laid out yet: have your agent lay it out, route it, and make its 3D model and Gerbers"
            }
            onClick={asking(asks === "rebuild" ? rebuildBoard : buildBoard)}
          >
            {asks === "rebuild" ? "Rebuild" : "Build"}
            <ArrowUpRightIcon />
          </button>
        </div>
      ) : says === "unfinished" ? (
        <UnfinishedBadge className="mt-1.5" />
      ) : (
        says === "building" && (
          <span className="mt-1.5 h-5 truncate text-xs leading-5 text-foreground/50">
            {board.building?.stage === "routing" &&
            board.building.progress !== null
              ? `Routing · ${Math.round(board.building.progress * 100)}%`
              : "Building"}
          </span>
        )
      )}
    </Pictured>
  )
}

/**
 * The bin at a draft's head: what it opens asks again, in the red of what cannot be
 * undone, before the draft is given up.
 */
function Discard({ back, onDiscard }: { back: string; onDiscard: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            data-discard
            className="-mr-1.5 grid size-6 cursor-pointer place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label="Discard this draft"
            title="Discard this draft"
          />
        }
      >
        <Trash2Icon />
      </DropdownMenuTrigger>
      <DropdownMenuContent {...KEEP} align="end" className="w-auto min-w-44">
        <DropdownMenuItem variant="destructive" onClick={onDiscard}>
          Discard draft, back to v{back}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Say a board is ignored in a project, or that it is not any more; and show it. */
const ignore = (projectId: string, board: Seen, ignored: boolean) =>
  void window.cad.devices
    .ignore(projectId, ignoreKey(board), ignored)
    .then(rereadMap)

/**
 * What a board is, for it to be told which it is when it is ignored or shown again: by
 * its chip where that was read, else by its USB; and that every one like it goes with
 * it, where it has no serial number to be told apart by.
 */
function ignoredSaid(board: Seen): { name: string; all: boolean } {
  return {
    name: board.chip ? chipSaid(board.chip).name : usbName(board),
    all: ignoreKey(board) === usbKind(board),
  }
}

/**
 * The eye at a device's head, where nothing says the board is its firmware's: what it
 * opens says the board is none of this project's, for it not to be shown beside its
 * firmware again (the Status row of which brings it back).
 */
function IgnoreBoard({ projectId, board }: { projectId: string; board: Seen }) {
  const { name, all } = ignoredSaid(board)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="-mr-1.5 grid size-6 cursor-pointer place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label="Ignore this board in this project"
            title="Not this project's board? Ignore it here"
          />
        }
      >
        <EyeOffIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent {...KEEP} align="end" className="w-auto min-w-44">
        <DropdownMenuItem
          title={
            all
              ? `It has no serial number to be told apart by: every ${name} is ignored in this project with it.`
              : "It stays ignored here, unplugged and plugged in again, until you show it again from the firmware's Status."
          }
          onClick={() => ignore(projectId, board, true)}
        >
          {all
            ? `Ignore every ${name} in this project`
            : "Ignore in this project"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * A firmware's Status where the only boards plugged in are ignored in its project: what
 * it opens shows one again.
 */
function Ignored({ projectId, boards }: { projectId: string; boards: Seen[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="-mr-1 flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1 text-foreground/45 outline-none hover:text-foreground/70 focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:text-foreground/70"
            title={`Plugged in, and ignored in this project: ${boards
              .map((one) => `${ignoredSaid(one).name} (${one.port})`)
              .join(", ")}`}
          />
        }
      >
        <span className="truncate">
          {boards.length > 1
            ? `${boards.length} ignored boards`
            : "Ignored board"}
        </span>
        <ChevronRightIcon className="size-3.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent {...KEEP} align="end" className="w-auto min-w-44">
        {boards.map((board) => {
          const { name, all } = ignoredSaid(board)
          return (
            <DropdownMenuItem
              key={board.port}
              title={board.port}
              onClick={() => ignore(projectId, board, false)}
            >
              {all ? `Show every ${name} again` : `Show ${name} again`}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** What a firmware card's buttons wait on, if anything (see `Card`). */
type Busy = "flashing" | "merging" | "working" | null

/**
 * One of a firmware's cards (see `firmwareCards`): its release, as it was kept, or its
 * draft, the code as it has been changed since. Each has its version, when a board was
 * last written with it, and Flash, always, which writes that one. What else is worth
 * knowing (see `firmwareLines`) is of the code as it is, so it is on the draft's card
 * where there is one. A release's card writes an earlier release too, where it has any;
 * a draft's has Merge, which makes it a release, and gives it up from its head.
 */
function FirmwareCard({
  firmware,
  project,
  board,
  draft,
  busy,
  lines,
  connection,
}: {
  firmware: MapFirmware
  project: MapProject
  board: BoardSummary | null
  draft: boolean
  /**
   * Its Flash (or Merge) was pressed, and the agent is not done with that yet; or the
   * agent is at work on it, asked some other way. Neither is to be pressed meanwhile.
   */
  busy: Busy
  lines: FirmwareLine[]
  connection: Connection
}) {
  const now = useNow()
  const send = useStore((state) => state.flash)
  const begin = useFlashing((state) => state.begin)
  const flash = (choice?: FlashChoice) => {
    begin(flashKey(project.id, firmware.name), draft)
    send(project.id, firmware.name, firmware.board, choice)
  }
  const sendMerge = useStore((state) => state.mergeDraft)
  const explainFlags = useStore((state) => state.explainFlags)
  const tag = firmwareTag(firmware)
  // what this card is of: the draft, or the release (the last, under a draft)
  const version = draft
    ? (tag?.version ?? null)
    : tag && !tag.draft
      ? tag.version
      : firmware.released
        ? firmware.version
        : null
  const choices = flashChoices(firmware).filter((one) => one.draft === draft)
  const merge = () => {
    if (!version) return
    begin(flashKey(project.id, firmware.name), true, "merge")
    sendMerge(project.id, firmware.name, firmware.board, version)
  }
  const said: Record<FirmwareLine, { text: string; title?: string }> = {
    trouble: { text: "Settings do not read" },
    behind: {
      text: `Built for rev ${firmware.builtFor}, not ${board?.revision}`,
    },
    failed: { text: "Last build failed" },
    undecided: {
      text:
        firmware.undecided === 1
          ? "1 board change to decide"
          : `${firmware.undecided} board changes to decide`,
    },
    newer: {
      text: "Changed since flashed",
      title: `Written to a board: ${firmware.flashedDraft?.version}. The draft now: ${firmware.now}`,
    },
  }
  return (
    <>
      <div className={cn(ROW, "h-11 border-b")}>
        <span className={NAMED}>Status</span>
        <Plugged
          connection={connection}
          part={firmware.part}
          projectId={project.id}
        />
      </div>
      <div className={cn(ROW, "h-[54px] border-b")}>
        <span className={NAMED}>Version</span>
        {version && (
          <Tag
            title={
              draft
                ? firmware.released
                  ? `Changed since v${firmware.version}: not released yet`
                  : "Not released yet"
                : "Released"
            }
          >
            {version}
            {draft && <span className="text-foreground/50">draft</span>}
          </Tag>
        )}
      </div>
      <div className={cn(ROW, "h-11")}>
        <span className={NAMED}>Last flashed</span>
        <LastFlashed
          flashed={draft ? firmware.flashedDraft : firmware.flashedRelease}
          // (a release's card says which release, where it was an earlier one)
          named={draft ? null : version}
          onBoard={firmware.flashed}
          now={now}
        />
      </div>
      {lines.length > 0 && (
        <div className="flex shrink-0 flex-col gap-1 border-t border-foreground/10 px-3.5 py-3 text-[13px] dark:border-[#232323]">
          {lines.map((line) => {
            const tone = cn(
              "flex h-5 min-w-0 items-center gap-2 [&_svg]:size-4 [&_svg]:shrink-0",
              line === "newer"
                ? "text-foreground/60"
                : "text-amber-600 dark:text-[#ffc600]"
            )
            // the board changes to decide: the agent asked to go over them again, from
            // what it wrote down when it raised them, however long ago that was
            return line === "undecided" ? (
              <button
                key={line}
                type="button"
                title="Have your agent explain what is to be decided, and what each choice would mean"
                aria-disabled={busy !== null}
                className={cn(
                  tone,
                  "group/explain self-start rounded-sm text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  busy ? "cursor-default" : "cursor-pointer"
                )}
                onClick={() => {
                  if (!busy)
                    explainFlags(
                      project.id,
                      firmware.name,
                      firmware.board,
                      firmware.undecided
                    )
                }}
              >
                <CircleAlertIcon />
                <span className="truncate">{said[line].text}</span>
                <ChevronRightIcon className="-ml-1 size-3.5! transition-transform duration-150 group-hover/explain:translate-x-0.5 motion-reduce:transition-none" />
              </button>
            ) : (
              <span key={line} title={said[line].title} className={tone}>
                <CircleAlertIcon />
                <span className="truncate">{said[line].text}</span>
              </span>
            )
          })}
        </div>
      )}
      {/* under a line from edge to edge, as a board's button is */}
      <div className="mt-auto flex gap-1.5 border-t border-foreground/10 px-3.5 py-3 dark:border-[#232323]">
        <button
          type="button"
          className={cn(
            ASK,
            "flex-1",
            busy &&
              "cursor-default text-foreground/50 hover:bg-foreground/5 dark:hover:bg-[#1e1e1e]"
          )}
          aria-busy={busy !== null}
          // (not `disabled`: it still says why while the pointer is on it)
          aria-disabled={busy !== null}
          title={
            busy === "flashing"
              ? "Your agent is writing it to the board: see the conversation"
              : busy
                ? "Your agent is at work on this firmware: Flash when it is done"
                : choices[0]
                  ? `Have your agent write ${label(choices[0])} to the board plugged in: one never written to as well`
                  : "Have your agent write it to the board plugged in: one never written to as well"
          }
          onClick={() => {
            if (!busy) flash(choices[0])
          }}
        >
          {busy === "flashing" ? (
            "Flashing…"
          ) : busy === "working" ? (
            "Working…"
          ) : (
            <>
              {lines.includes("failed") ? "Flash again" : "Flash"}
              <ArrowUpRightIcon />
            </>
          )}
        </button>
        {/* a draft made a release, as the version it says */}
        {draft && version && (
          <button
            type="button"
            className={cn(
              ASK,
              "flex-1",
              busy &&
                "cursor-default text-foreground/50 hover:bg-foreground/5 dark:hover:bg-[#1e1e1e]"
            )}
            aria-busy={busy === "merging"}
            aria-disabled={busy !== null}
            title={
              busy === "merging"
                ? "Your agent is making it a release: see the conversation"
                : busy
                  ? "Your agent is at work on this firmware: Merge when it is done"
                  : `Have your agent release this draft as v${version}: kept as it is, for any board to be written with`
            }
            onClick={() => {
              if (!busy) merge()
            }}
          >
            {busy === "merging" ? (
              "Merging…"
            ) : (
              <>
                Merge
                <GitMergeIcon />
              </>
            )}
          </button>
        )}
        {/* the releases before the last, where it has any (not while the agent is at
            it: nothing else is to be asked of the firmware meanwhile) */}
        {!busy && choices.length > 1 && (
          <PreviousReleases choices={choices.slice(1)} onFlash={flash} />
        )}
        {/* its secrets, on its last card: the draft's, where it has one */}
        {(draft || !(firmware.now && draftOf(firmware.now))) && (
          <SecretsDialog
            projectId={project.id}
            firmware={firmware.name}
            button={ASK}
            keep={KEEP}
          />
        )}
      </div>
    </>
  )
}

/** What a firmware's card has where none of its boards is plugged in. */
const UNPLUGGED: Connection = { state: "none" }

/** The dot that says a board is plugged in. */
const Lit = () => (
  <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
)

/**
 * How a firmware stands with the boards plugged into this computer: its board is one of
 * them, one is being asked what it runs, there is a board the app does not know (which
 * Flash would write to), or there is none.
 */
function Plugged({
  connection,
  part,
  projectId,
}: {
  connection: Connection
  /** the chip its board is designed with, by its part number, where that is known */
  part: string | null
  projectId: string
}) {
  // (a board plugged in whose chip was read, and is the one its board is designed with)
  const fits =
    connection.state === "unknown" && connection.fits && part
      ? ` Its chip is the one this firmware's board is designed with (${part}).`
      : ""
  if (connection.state === "connected")
    return (
      <span
        className="flex min-w-0 items-center gap-1.5"
        title={
          connection.version === null
            ? `Its board is plugged in, on ${connection.board.port}`
            : connection.running
              ? `Its board is plugged in, on ${connection.board.port}: it says it runs ${connection.version}`
              : `Its board is plugged in, on ${connection.board.port}: it was last written with ${connection.version}`
        }
      >
        <Lit />
        <span className="truncate">Connected</span>
      </span>
    )
  if (connection.state === "checking")
    return <span className="text-foreground/45">Checking…</span>
  // a new board, never written to: it said so itself
  if (
    connection.state === "unknown" &&
    connection.boards.every((one) => one.blank)
  )
    return (
      <span
        className="flex min-w-0 items-center gap-1.5"
        title={`A new board is plugged in, with nothing on it yet (${connection.boards
          .map((one) => one.port)
          .join(", ")}).${fits} Flash writes this firmware to it.`}
      >
        <Lit />
        <span className="truncate">New board</span>
      </span>
    )
  if (connection.state === "unknown")
    return (
      <span
        className="truncate text-foreground/60"
        title={`Plugged in, and not a board Enclose knows: ${connection.boards
          .map((one) =>
            one.product ? `${one.product} (${one.port})` : one.port
          )
          .join(", ")}.${fits} Flash writes this firmware to it.`}
      >
        Unknown board
      </span>
    )
  // a board is plugged in that the user said is none of this project's
  if (connection.state === "none" && connection.ignored?.length)
    return <Ignored projectId={projectId} boards={connection.ignored} />
  // a board is plugged in, and is not this firmware's: its chip is another. Its board is
  // not connected, as where none is, and only the pointer on it says why the one there
  // is not
  const other = connection.differs?.at(0)
  if (other?.chip) {
    const { name, has } = chipSaid(other.chip)
    return (
      <span
        className="truncate text-foreground/45"
        title={`The board plugged in (${other.port}) is not this firmware's: its chip is ${name}${
          has ? ` (${has})` : ""
        }${part ? `, and this firmware's board is designed with ${part}` : ""}.`}
      >
        Not connected
      </span>
    )
  }
  return <span className="text-foreground/45">Not connected</span>
}

/**
 * The board plugged into this computer that a firmware would be written to, beside the
 * firmware's card and joined to the row of it that says so: what it is, by its USB, its
 * serial number, the port it is on, and how it stands. For Flash to be pressed knowing
 * where it goes.
 */
function DeviceCard({
  connection,
  firmware,
}: {
  connection: Connection
  /** the firmware it is beside, which what it runs is said by */
  firmware: MapFirmware | undefined
}) {
  const boards = seenBy(connection)
  const board = boards.at(0)
  if (!board) return null
  const more = boards.length - 1
  const chip = board.chip ? chipSaid(board.chip) : null
  const fits = connection.state === "unknown" && connection.fits
  const row = cn(ROW, "h-11 gap-3 border-b")
  const said = board.denied
    ? "Its port cannot be opened"
    : connection.state === "connected"
      ? connection.version === null
        ? "This firmware's board"
        : `${connection.running ? "Runs" : "Written with"} ${
            versionSaid(connection.version, firmware).text
          }`
      : connection.state === "checking"
        ? board.blank
          ? "Empty. Reading its chip…"
          : "Asking what it runs…"
        : more > 0
          ? `And ${more} more: Flash asks which`
          : board.blank
            ? fits
              ? "Empty. Chip matches"
              : "Empty. Nothing on it yet"
            : fits
              ? "Chip matches"
              : "Does not say what it runs"
  return (
    <>
      <div
        className={row}
        title={`${board.product ?? "USB serial device"} (USB ${board.vid
          .toString(16)
          .padStart(4, "0")}:${board.pid.toString(16).padStart(4, "0")})`}
      >
        <span className={NAMED}>{chip ? "Chip" : "USB"}</span>
        <span className="truncate">{chip?.name ?? usbName(board)}</span>
      </div>
      {chip?.has && (
        <div
          className={row}
          title={`What its chip has: ${chip.has
            .replace(/^(\d+ MB)/, "$1 of flash")
            .replace(/ MB PSRAM/, " MB of PSRAM")}`}
        >
          <span className={NAMED}>Memory</span>
          <span className="truncate tabular-nums">{chip.has}</span>
        </div>
      )}
      <div className={row} title={board.serial ?? undefined}>
        <span className={NAMED}>Serial</span>
        <span
          className={cn(
            "truncate tabular-nums",
            !board.serial && "text-foreground/45"
          )}
        >
          {board.serial ?? "None"}
        </span>
      </div>
      <div className={row} title={board.port}>
        <span className={NAMED}>Port</span>
        <span className="truncate">{board.port.replace(/^\/dev\//, "")}</span>
      </div>
      <div
        className="flex h-11 shrink-0 items-center gap-2 px-3.5 text-[13px] text-foreground/60"
        title={
          board.denied
            ? "This computer does not let Enclose open the board's port. On Linux, add yourself to the dialout group (sudo usermod -aG dialout $USER), then log out and back in."
            : connection.state === "connected" && connection.version !== null
              ? versionSaid(connection.version, firmware).more
              : said
        }
      >
        <span className="truncate">{said}</span>
      </div>
    </>
  )
}

/**
 * The port of the board a firmware's tests would run on: the one plugged in beside it,
 * where there is one, and it is not still being asked what it runs.
 */
function testedPort(connection: Connection): string | null {
  const boards = seenBy(connection)
  return boards.length === 1 && connection.state !== "checking"
    ? boards[0].port
    : null
}

/**
 * A version a board runs, as it is said beside a firmware: a release by its number
 * ("v1.0.0"); a draft as the one the firmware's code is now ("this draft") or one from
 * before it was changed ("an earlier draft"), which the letters at the end of a draft's
 * full version tell (they name the code it was built from). And the whole of it, for
 * whoever wants it.
 */
function versionSaid(
  version: string,
  firmware: MapFirmware | undefined
): { text: string; more: string } {
  const of = draftOf(version)
  if (of === null)
    return { text: `v${version}`, more: `Version ${version}, a release` }
  // a draft that was since released as it was: that release, in all but name
  const release = firmware?.built[/\+([0-9a-f]+)$/.exec(version)?.[1] ?? ""]
  if (release)
    return {
      text: `v${release}`,
      more: `The code of version ${release}, written to it before that was released. In full: ${version}.`,
    }
  const now = firmware?.now === version
  return {
    text: now ? "this draft" : "an earlier draft",
    more: `A draft of ${of}, not released yet${
      now
        ? ": the code as it is now"
        : ": the code has been changed since, or is another's"
    }. In full: ${version} (the letters at the end name the code it was built from).`,
  }
}

/**
 * When a board was last written with what a firmware's card is of: fainter where the
 * board has been written with something else since, and with which release, where that
 * was not the one the card names.
 */
function LastFlashed({
  flashed,
  named,
  onBoard,
  now,
}: {
  flashed: MapFirmware["flashed"]
  named: string | null
  onBoard: MapFirmware["flashed"]
  now: number
}) {
  const at = flashed ? Date.parse(flashed.at) : NaN
  if (!flashed || !Number.isFinite(at))
    return <span className="text-foreground/45">Never</span>
  const when = ago(at, now) === "now" ? "just now" : `${ago(at, now)} ago`
  const other =
    named !== null && flashed.version !== named ? `v${flashed.version}` : null
  const there = onBoard?.at === flashed.at
  return (
    <span
      className={cn("truncate", !there && "text-foreground/45")}
      title={
        there
          ? `Version ${flashed.version}: what the board runs`
          : `Version ${flashed.version}: the board has been written with another since`
      }
    >
      {other ? `${other} · ${when}` : when}
    </span>
  )
}

/**
 * Keeps a press in the dialog to itself: the dialog is drawn over everything, but its
 * presses would otherwise reach the map it was opened from, which would take them for
 * its own and move under the pointer.
 */
const KEEP = {
  onPointerDown: (event: React.PointerEvent) => event.stopPropagation(),
  onDoubleClick: (event: React.MouseEvent) => event.stopPropagation(),
}

/**
 * The releases of a firmware before its last, newest first, in a dialog its button opens:
 * each with a Flash of its own, which asks the agent to write it to the board plugged in.
 * Always as tall, few or many, and scrolled where they are many.
 */
function PreviousReleases({
  choices,
  onFlash,
}: {
  choices: FlashChoice[]
  onFlash: (choice: FlashChoice) => void
}) {
  const [open, setOpen] = React.useState(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Tooltip disableHoverablePopup>
        <TooltipTrigger
          render={
            <Dialog.Trigger
              render={
                <button
                  type="button"
                  className={cn(ASK, "w-9 shrink-0")}
                  aria-label="Previous releases"
                />
              }
            />
          }
        >
          <ListIcon />
        </TooltipTrigger>
        {!open && <TooltipContent>Previous releases</TooltipContent>}
      </Tooltip>
      <Dialog.Portal>
        <Dialog.Backdrop
          {...KEEP}
          className="fixed inset-0 z-50 bg-black/40 duration-150 dark:bg-black/60 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        />
        <Dialog.Popup
          {...KEEP}
          className="no-drag fixed top-1/2 left-1/2 z-50 flex h-[26rem] w-96 -translate-1/2 flex-col rounded-3xl bg-card pt-6 shadow-2xl ring-1 ring-foreground/10 duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0"
        >
          <Dialog.Title className="px-6 pb-3 text-base font-semibold">
            Previous releases
          </Dialog.Title>
          <ScrollArea className="min-h-0 flex-1">
            <ul className="flex flex-col px-3 pb-3">
              {choices.map((choice) => (
                <li
                  key={choice.version}
                  className="flex items-center justify-between gap-3 rounded-2xl py-2 pr-2 pl-3 hover:bg-foreground/5"
                >
                  <span className="text-sm font-medium tabular-nums">
                    {label(choice)}
                  </span>
                  <button
                    type="button"
                    className={cn(ASK, "h-8 px-3")}
                    title={`Have your agent write ${label(choice)} to the board plugged in`}
                    onClick={() => {
                      setOpen(false)
                      onFlash(choice)
                    }}
                  >
                    Flash
                    <ArrowUpRightIcon />
                  </button>
                </li>
              ))}
            </ul>
          </ScrollArea>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** A version that can be written to a board, as the card and its dialog say it. */
const label = (choice: FlashChoice) =>
  choice.draft ? `v${choice.version} draft` : `v${choice.version}`

/** How big the dot at each end of a line is: its radius. */
const DOT = 2

/**
 * The lines between the cards, under them, each with a dot at either end; and on each
 * link between two projects, the symbol for how its two things connect (see `routes`).
 */
function Lines({
  layout,
  working,
  merging,
}: {
  layout: MapLayout
  /** the cards an agent is at work on just now, by their ids */
  working: Set<string>
  /** the drafts' cards the agent was asked to make releases of, by their ids */
  merging: Set<string>
}) {
  const drawn = routes(layout)
  return (
    <>
      <svg
        className="pointer-events-none absolute top-0 left-0 -z-10 overflow-visible"
        width={layout.box.width}
        height={layout.box.height}
      >
        {drawn.map(({ edge, d, ends }) => {
          const joins =
            edge.kind === "link" ||
            edge.kind === "plugged" ||
            edge.kind === "bench"
          const colour = joins
            ? "stroke-foreground/45 fill-foreground/45"
            : "stroke-foreground/12 fill-foreground/12"
          return (
            <g key={edge.id} className={colour}>
              <path
                d={d}
                fill="none"
                strokeWidth={1}
                // what connects two things is in dots, however they connect (the symbol
                // on it says how); what a project has in it, whole and fainter (a dash
                // of nothing, its round ends a dot)
                strokeDasharray={joins ? "0 3" : undefined}
                strokeLinecap="round"
              />
              {ends.map(([x, y], at) => (
                <circle key={at} cx={x} cy={y} r={DOT} stroke="none" />
              ))}
            </g>
          )
        })}
      </svg>
      {/* from a firmware an agent is at work on to the board plugged in, a light goes
          along the line, over and over (`.flowing`): what is made there is on its way;
          and on from the board to its Test card, while its tests are being written.
          From a draft being made a release, it goes back along the line to the
          release's card instead: that is where the draft is going */}
      {drawn.map(({ edge, ends: [[x1, y], [x2]] }) => {
        const merged = edge.kind === "draft" && merging.has(edge.to)
        const written =
          (edge.kind === "plugged" &&
            working.has(edge.from) &&
            !merging.has(edge.from)) ||
          (edge.kind === "bench" && working.has(edge.to))
        return (
          (merged || written) && (
            <div
              key={edge.id}
              className="flowing pointer-events-none absolute -z-10 h-0.5 rounded-full"
              style={{
                left: x1,
                top: y - 1,
                width: x2 - x1,
                // (the light runs left to right: turned round, right to left)
                transform: merged ? "scaleX(-1)" : undefined,
              }}
            />
          )
        )
      })}
      {drawn.map(
        ({ edge, mid }) =>
          // (a board plugged in is joined by the line alone: it says how itself)
          edge.kind === "link" && <Joint key={edge.id} edge={edge} at={mid} />
      )}
    </>
  )
}

/** The symbols for what joins two things, and what each is called. */
const VIA: Record<Via, { icon: React.ReactNode; label: string }> = {
  wire: { icon: <CableIcon />, label: "Wire" },
  bluetooth: { icon: <BluetoothIcon />, label: "Bluetooth" },
  wifi: { icon: <WifiIcon />, label: "Wi-Fi" },
  radio: { icon: <RadioIcon />, label: "Radio" },
  usb: { icon: <UsbIcon />, label: "USB" },
  fitted: { icon: <PuzzleIcon />, label: "Fitted together" },
}

/**
 * In the middle of a line between two things that connect: the symbol for what joins
 * them, in a ring, and how, in a few words, beside it while the pointer is on the ring.
 */
function Joint({ edge, at }: { edge: MapEdge; at: [number, number] }) {
  const via = edge.via ? VIA[edge.via] : null
  const said = edge.why || via?.label
  const words = React.useRef<HTMLSpanElement>(null)
  useSnug(words, said)
  return (
    <div
      className="pointer-events-none absolute flex w-max -translate-y-1/2 items-center gap-2"
      // the ring is on the line, by its middle, and the words go off to its right (as
      // wide as they need: the map's world is no width, and would squeeze them)
      style={{ left: at[0] - 16, top: at[1] }}
    >
      <div
        className={cn(
          "peer pointer-events-auto flex size-8 shrink-0 items-center justify-center rounded-full text-foreground/80 transition-colors hover:text-foreground [&>svg]:size-4",
          // on the ground, in a circle of it that the line stops at
          GROUND
        )}
      >
        {via?.icon ?? <LinkIcon />}
      </div>
      {said && (
        <span
          ref={words}
          className="w-max max-w-64 rounded-lg bg-foreground px-3 py-2 text-xs leading-[1.45] text-balance text-background opacity-0 shadow-sm transition-opacity duration-150 peer-hover:opacity-100 motion-reduce:transition-none"
        >
          {said}
        </span>
      )}
    </div>
  )
}

/**
 * Keeps a box of words as wide as its widest line, and no wider: words balanced over two
 * lines leave the box as wide as it may be, and the space over on the right shows.
 */
function useSnug(
  ref: React.RefObject<HTMLElement | null>,
  text: string | undefined
) {
  React.useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    // as wide as it may be, for the words to balance in that, then as wide as its widest
    // line
    box.style.width = ""
    const range = document.createRange()
    range.selectNodeContents(box)
    // (as the map is laid out, before its zoom)
    const scale = box.getBoundingClientRect().width / box.offsetWidth || 1
    const style = getComputedStyle(box)
    const sides = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
    box.style.width = `${Math.ceil(range.getBoundingClientRect().width / scale + sides)}px`
  }, [ref, text])
}
