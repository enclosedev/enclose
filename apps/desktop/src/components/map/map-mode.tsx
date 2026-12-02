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
import { cn } from "cn"
import {
  BluetoothIcon,
  ArrowUpRightIcon,
  BoxIcon,
  CableIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CpuIcon,
  LinkIcon,
  PuzzleIcon,
  RadioIcon,
  UsbIcon,
  WifiIcon,
} from "lucide-react"

import type { BoardSummary } from "@shared/api"
import { draftOf } from "@shared/firmware-format"
import {
  boardAsks,
  boardSays,
  CARD,
  discardsTo,
  firmwareLines,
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
import { UnfinishedBadge } from "@/components/pcb/board-steps"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useBoardPictures } from "@/components/pcb/pictures"
import { flatZoom, PINCH } from "@/components/viewport/rig"
import {
  fitting,
  zoomedOn,
  type Camera,
  type Edges,
} from "@/components/inspiration/layout"
import { useMap } from "@/lib/map"
import { usePreferences } from "@/lib/preferences"
import { scrollSource } from "@/lib/scroll"
import { useStore } from "@/lib/store"
import { ago, useNow } from "@/lib/time"
import { useModelPicture } from "./model-picture"

/** What floats over the map, kept clear: its title, the buttons down the right. */
const EDGES: Edges = { top: 64, right: 72, bottom: 72, left: 24 }
/** The ground the map is drawn on, plain: what a link's symbol stands on too. */
const GROUND = "bg-[#f3f3f3] dark:bg-[#0e0e0e]"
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
    const timer = setInterval(read, READ_EVERY_MS)
    return () => {
      stopped = true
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
  const layout = React.useMemo(() => laidOut(map), [map])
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
    if ((event.target as HTMLElement).closest("button")) return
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
    if (!project) return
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
        {map.projects.map((project) => (
          <Cards key={project.id} project={project} layout={layout} />
        ))}
        <Lines layout={layout} />
      </div>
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

/** One project's cards: its model, its boards and their firmware. */
function Cards({
  project,
  layout,
}: {
  project: MapProject
  layout: MapLayout
}) {
  const pictures = useBoardPictures(project.id, project.boards)
  return layout.nodes
    .filter((node) => node.project === project.id)
    .map((node) => (
      <Card key={node.id} node={node} project={project} pictures={pictures} />
    ))
}

/** What each kind of card is called at its head, and its symbol there. */
const KIND: Record<MapNodeKind, { label: string; icon: React.ReactNode }> = {
  model: { label: "Model", icon: <BoxIcon /> },
  board: { label: "Board", icon: <BoardIcon /> },
  firmware: { label: "Firmware", icon: <CpuIcon /> },
}
/**
 * A card's head, the same on every kind: a strip of grey a little off the card's own
 * colour (`--head`: near black in the dark, near white in the light), under words and a
 * symbol that stand out on it (`--head-words`). While the pointer is on the card, the
 * strip is a little further off: lighter in the dark, darker in the light.
 */
const HEAD =
  "[--head:#f0f0f0] [--head-words:black] hover:[--head:#e2e2e2] dark:[--head:#171717] dark:[--head-words:white] dark:hover:[--head:#272727]"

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

/** What a card asks the agent with, in the user's name: a button the width of the card. */
const ASK =
  "inline-flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-full border border-foreground/10 bg-foreground/5 text-sm font-medium outline-none transition-colors select-none hover:bg-foreground/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:border-[#2b2b2b] dark:bg-[#1e1e1e] dark:hover:bg-[#2a2a2a] [&_svg]:size-4 [&_svg]:shrink-0"

/** One card: the model, a board, or a firmware, with what kind it is at its head. */
function Card({
  node,
  project,
  pictures,
}: {
  node: MapNode
  project: MapProject
  pictures: Record<string, string>
}) {
  const name = node.id.slice(nodeId(project.id, node.kind).length)
  const board =
    node.kind === "board"
      ? project.boards.find((one) => one.id === name)
      : undefined
  const firmware =
    node.kind === "firmware"
      ? project.firmware.find((one) => one.name === name)
      : undefined
  const opens = !project.here || node.kind !== "firmware"
  const kind = KIND[node.kind]
  return (
    <div
      data-node={node.id}
      className={cn(
        "absolute flex flex-col overflow-hidden rounded-[10px] bg-white text-foreground shadow-sm ring-1 ring-foreground/10 dark:bg-black dark:ring-transparent",
        opens &&
          "cursor-pointer hover:ring-foreground/20 dark:hover:ring-foreground/10",
        HEAD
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
        className="flex shrink-0 items-center justify-between px-3.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none [&_svg]:size-3.5"
        style={{
          height: CARD.head,
          color: "var(--head-words)",
          background: "var(--head)",
        }}
      >
        {kind.label}
        {kind.icon}
      </div>
      {node.kind === "model" ? (
        <ModelCard project={project} />
      ) : board ? (
        <BoardCard
          board={board}
          picture={pictures[board.id]}
          project={project}
        />
      ) : firmware ? (
        <FirmwareCard
          firmware={firmware}
          project={project}
          board={
            project.boards.find((one) => one.id === firmware.board) ?? null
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
      {tag && <div className="absolute top-5 right-[18px]">{tag}</div>}
      {/* all of it, not cropped: as the view opens on a model, as a board is listed */}
      <div className="flex h-[218px] w-full shrink-0 items-center justify-center pt-9">
        {picture ? (
          <img
            src={picture}
            alt=""
            draggable={false}
            className="h-[170px] w-full object-contain"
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
}: {
  board: BoardSummary
  picture: string | undefined
  project: MapProject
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
      tag={board.revision && <Tag>Rev {board.revision}</Tag>}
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
 * A firmware: the version its code is, a release or the draft after it; when a board was
 * last written with it; what else is worth knowing of it (see `firmwareLines`); and
 * Flash, always: of that version, or of another chosen beside it, where it has more than
 * one. A draft is given up there too.
 */
function FirmwareCard({
  firmware,
  project,
  board,
}: {
  firmware: MapFirmware
  project: MapProject
  board: BoardSummary | null
}) {
  const now = useNow()
  const flash = useStore((state) => state.flash)
  const discardDraft = useStore((state) => state.discardDraft)
  const tag = firmwareTag(firmware)
  const choices = flashChoices(firmware)
  const back = discardsTo(firmware)
  /** whether giving the draft up was asked once: it is given up when asked again */
  const [sure, setSure] = React.useState(false)
  const lines = firmwareLines(firmware, board)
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
      text: "Newer code not on the board",
      title: `On the board: ${firmware.flashed?.version}. The draft now: ${firmware.now}`,
    },
  }
  return (
    <>
      <div className="flex h-[54px] shrink-0 items-center justify-between gap-2 border-b border-foreground/10 px-3.5 text-sm dark:border-[#232323]">
        <span>Version</span>
        {tag && (
          <Tag
            title={
              tag.draft
                ? firmware.released
                  ? `Changed since v${firmware.version}: not released yet`
                  : "Not released yet"
                : "Released"
            }
          >
            {tag.version}
            {tag.draft && <span className="text-foreground/50">draft</span>}
          </Tag>
        )}
      </div>
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 px-3.5 text-sm">
        <span className="shrink-0">Last flashed</span>
        <LastFlashed firmware={firmware} now={now} />
      </div>
      {lines.length > 0 && (
        <div className="flex shrink-0 flex-col gap-1 border-t border-foreground/10 px-3.5 py-3 text-sm dark:border-[#232323]">
          {lines.map((line) => (
            <span
              key={line}
              title={said[line].title}
              className={cn(
                "flex h-5 min-w-0 items-center gap-2 [&_svg]:size-4 [&_svg]:shrink-0",
                line === "newer"
                  ? "text-foreground/60"
                  : "text-amber-600 dark:text-[#ffc600]"
              )}
            >
              <CircleAlertIcon />
              <span className="truncate">{said[line].text}</span>
            </span>
          ))}
        </div>
      )}
      {/* under a line from edge to edge, as a board's button is */}
      <div className="mt-auto flex gap-1.5 border-t border-foreground/10 px-3.5 py-3 dark:border-[#232323]">
        <button
          type="button"
          className={cn(ASK, "flex-1")}
          title={
            choices[0]
              ? `Have your agent write ${label(choices[0])} to the board plugged in: one never written to as well`
              : "Have your agent write it to the board plugged in: one never written to as well"
          }
          onClick={() =>
            flash(project.id, firmware.name, firmware.board, choices[0])
          }
        >
          {lines.includes("failed") ? "Flash again" : "Flash"}
          <ArrowUpRightIcon />
        </button>
        {/* another version of it, or its draft given up: only where there is either */}
        {(choices.length > 1 || back) && (
          <DropdownMenu onOpenChange={(open) => !open && setSure(false)}>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  className={cn(ASK, "w-9 shrink-0")}
                  aria-label="Flash another version, or discard the draft"
                  title="Flash another version, or discard the draft"
                />
              }
            >
              <ChevronDownIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-44">
              {choices.map((choice) => (
                <DropdownMenuItem
                  key={`${choice.version}${choice.draft ? ":draft" : ""}`}
                  onClick={() =>
                    flash(project.id, firmware.name, firmware.board, choice)
                  }
                >
                  Flash {label(choice)}
                </DropdownMenuItem>
              ))}
              {back && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    // asked twice: the first only says what it would do
                    closeOnClick={sure}
                    onClick={() =>
                      sure
                        ? discardDraft(
                            project.id,
                            firmware.name,
                            firmware.board,
                            back
                          )
                        : setSure(true)
                    }
                  >
                    {sure ? `Go back to v${back}?` : "Discard draft"}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </>
  )
}

/**
 * When a firmware was last written to a board: and which version, where that is not the
 * one its card names (a release under a draft, a draft given up since).
 */
function LastFlashed({
  firmware,
  now,
}: {
  firmware: MapFirmware
  now: number
}) {
  const flashed = firmware.flashed
  const at = flashed ? Date.parse(flashed.at) : NaN
  if (!flashed || !Number.isFinite(at))
    return <span className="text-foreground/45">Never</span>
  const when = ago(at, now) === "now" ? "just now" : `${ago(at, now)} ago`
  const draft = draftOf(flashed.version)
  // (a draft from before the draft was changed is said under it, as newer code)
  const other =
    firmware.now === null ||
    flashed.version === firmware.now ||
    (draft !== null && draft === draftOf(firmware.now))
      ? null
      : draft !== null
        ? "draft"
        : `v${flashed.version}`
  return (
    <span className="truncate" title={`Version ${flashed.version}`}>
      {other ? `${other} · ${when}` : when}
    </span>
  )
}

/** A version that can be written to a board, as its menu says it. */
const label = (choice: FlashChoice) =>
  choice.draft ? `v${choice.version} draft` : `v${choice.version}`

/** How big the dot at each end of a line is: its radius. */
const DOT = 2

/**
 * The lines between the cards, under them, each with a dot at either end; and on each
 * link, the symbol for how its two things connect (see `routes`).
 */
function Lines({ layout }: { layout: MapLayout }) {
  const drawn = routes(layout)
  return (
    <>
      <svg
        className="pointer-events-none absolute top-0 left-0 -z-10 overflow-visible"
        width={layout.box.width}
        height={layout.box.height}
      >
        {drawn.map(({ edge, d, ends }) => {
          const colour =
            edge.kind === "link"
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
                strokeDasharray={edge.kind === "link" ? "0 3" : undefined}
                strokeLinecap="round"
              />
              {ends.map(([x, y], at) => (
                <circle key={at} cx={x} cy={y} r={DOT} stroke="none" />
              ))}
            </g>
          )
        })}
      </svg>
      {drawn.map(
        ({ edge, mid }) =>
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
