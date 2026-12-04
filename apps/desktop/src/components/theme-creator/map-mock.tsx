// The project map as the theme creator shows it, for its colours to be seen as they are
// picked: a board, its firmware's release and draft, the board plugged in, and its Test
// card with a run in it, joined as the map joins them. Drawn in the map's own classes and
// tokens (components/map/map-mode.tsx, src/index.css), but of nothing real.
import * as React from "react"
import { cn } from "cn"
import { ArrowUpRightIcon, CpuIcon, GitMergeIcon, PlayIcon } from "lucide-react"

import { BoardIcon } from "@/components/icons"

/**
 * The classes of each thing, in a look. Not by `dark:`, which goes by the window's own
 * look, and not by the look the mock is drawn in, which can be the other.
 */
function classesIn(dark: boolean) {
  const line = dark ? "border-[#232323]" : "border-foreground/10"
  const round = dark
    ? "border-[#2b2b2b] bg-[#1e1e1e]"
    : "border-foreground/10 bg-foreground/5"
  return {
    card: cn(
      "absolute flex flex-col overflow-hidden rounded-[10px] bg-(--map-card) text-foreground shadow-sm",
      !dark && "ring-1 ring-foreground/10"
    ),
    row: cn(
      "flex h-11 shrink-0 items-center justify-between gap-2 border-b px-3.5 text-[13px]",
      line
    ),
    line,
    button: cn(
      "inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full border text-[13px] font-medium [&_svg]:size-3.5",
      round
    ),
    round,
    tag: cn(
      "inline-flex h-7 items-center rounded-full px-2.5 text-xs font-medium tabular-nums",
      dark ? "bg-[#232323]" : "bg-foreground/8"
    ),
  }
}
type Classes = ReturnType<typeof classesIn>
const Look = React.createContext<Classes>(classesIn(false))

const NAMED = "shrink-0 text-foreground/55"

/** Where each card is, and how big, in the view's own pixels. */
const AT = {
  board: { left: 24, top: 110, width: 180, height: 176 },
  firmware: { left: 24, top: 330, width: 180, height: 230 },
  draft: { left: 24, top: 600, width: 180, height: 142 },
  device: { left: 248, top: 330, width: 180, height: 170 },
  test: { left: 472, top: 330, width: 404, height: 300 },
}

/** The middle of the row a card is joined at: its first, under its head. */
const JOINED = AT.firmware.top + 38 + 22

function Card({
  at,
  head,
  label,
  icon,
  children,
}: {
  at: React.CSSProperties
  head: "map-head" | "map-head-draft" | "map-head-device"
  label: string
  icon?: React.ReactNode
  children: React.ReactNode
}) {
  const look = React.useContext(Look)
  return (
    <div className={cn(look.card, head)} style={at}>
      <div
        className="flex h-[38px] shrink-0 items-center justify-between px-3.5 text-xs font-medium [&_svg]:size-3.5"
        style={{ color: "var(--head-words)", background: "var(--head)" }}
      >
        {label}
        {icon}
      </div>
      {children}
    </div>
  )
}

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className={React.useContext(Look).row}>
      <span className={NAMED}>{name}</span>
      {children}
    </div>
  )
}

/** What the run in the Test card says. */
const SAID = [
  ["0:00.0", "Running “Turn the dial”", "app"],
  ["0:00.0", "Turn the dial a click or two", "app"],
  ["0:01.4", "[I] dial: volume 11/20", "board"],
  ["0:01.6", "[I] dial: volume 12/20", "board"],
  ["0:01.9", "[I] dial: volume 13/20", "board"],
  ["0:02.1", "Done: the board said “volume”", "app"],
] as const

/** A line between two cards: dotted where they are joined, faint where one has the other. */
function Line({
  from,
  to,
  joins,
}: {
  from: [number, number]
  to: [number, number]
  joins?: boolean
}) {
  return (
    <g
      className={
        joins
          ? "fill-foreground/45 stroke-foreground/45"
          : "fill-foreground/12 stroke-foreground/12"
      }
    >
      <line
        x1={from[0]}
        y1={from[1]}
        x2={to[0]}
        y2={to[1]}
        strokeWidth={1}
        strokeLinecap="round"
        strokeDasharray={joins ? "0 3" : undefined}
      />
      <circle cx={from[0]} cy={from[1]} r={2} stroke="none" />
      <circle cx={to[0]} cy={to[1]} r={2} stroke="none" />
    </g>
  )
}

export function MapMock({ dark }: { dark: boolean }) {
  const middle = AT.board.left + AT.board.width / 2
  const look = classesIn(dark)
  return (
    <Look.Provider value={look}>
      <div className="absolute inset-0 bg-(--map-ground)">
        <svg className="pointer-events-none absolute inset-0 size-full">
          <Line
            from={[middle, AT.board.top + AT.board.height]}
            to={[middle, AT.firmware.top]}
          />
          <Line
            from={[middle, AT.firmware.top + AT.firmware.height]}
            to={[middle, AT.draft.top]}
          />
          <Line
            joins
            from={[AT.firmware.left + AT.firmware.width, JOINED]}
            to={[AT.device.left, JOINED]}
          />
          <Line
            joins
            from={[AT.device.left + AT.device.width, JOINED]}
            to={[AT.test.left, JOINED]}
          />
        </svg>
        <Card at={AT.board} head="map-head" label="Board" icon={<BoardIcon />}>
          <Row name="Revision">
            <span className={look.tag}>B</span>
          </Row>
          <Row name="Parts">24</Row>
          <Row name="Status">Ready to order</Row>
        </Card>
        <Card
          at={AT.firmware}
          head="map-head"
          label="Firmware"
          icon={<CpuIcon />}
        >
          <Row name="Status">
            <span className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-finished" />
              Connected
            </span>
          </Row>
          <Row name="Version">
            <span className={look.tag}>0.0.2</span>
          </Row>
          <Row name="Last flashed">2h ago</Row>
          <div className="mt-auto flex gap-1.5 px-3.5 py-3">
            <span className={look.button}>
              Flash
              <ArrowUpRightIcon />
            </span>
          </div>
        </Card>
        <Card
          at={AT.draft}
          head="map-head-draft"
          label="Firmware draft"
          icon={<CpuIcon />}
        >
          <Row name="Version">
            <span className={look.tag}>0.0.3-dev</span>
          </Row>
          <div className="mt-auto flex gap-1.5 px-3.5 py-3">
            <span className={look.button}>
              Flash
              <ArrowUpRightIcon />
            </span>
            <span className={look.button}>
              Merge
              <GitMergeIcon />
            </span>
          </div>
        </Card>
        <Card at={AT.device} head="map-head-device" label="Device">
          <Row name="USB">ESP32-S3</Row>
          <Row name="Port">cu.usbmodem2101</Row>
          <div className="flex h-11 items-center px-3.5 text-[13px] text-foreground/60">
            Runs v0.0.2
          </div>
        </Card>
        <Card at={AT.test} head="map-head-device" label="Test">
          <div className="flex min-h-0 flex-1">
            <div
              className={cn("flex w-44 shrink-0 flex-col border-r", look.line)}
            >
              {["Watch", "Play the tone", "Turn the dial", "Cycle the LED"].map(
                (name) => (
                  <div
                    key={name}
                    className={cn(
                      "flex h-11 shrink-0 items-center gap-2 border-b pr-2.5 pl-3.5",
                      look.line,
                      name === "Turn the dial" && "bg-foreground/[0.05]"
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate text-xs">
                      {name}
                    </span>
                    <span
                      className={cn(
                        "grid size-6 shrink-0 place-items-center rounded-full border [&_svg]:size-2.5",
                        look.round
                      )}
                    >
                      <PlayIcon className="fill-current" />
                    </span>
                  </div>
                )
              )}
            </div>
            <div className="min-w-0 flex-1 bg-(--map-log) px-3 pt-2.5 font-machine text-[11px] leading-[1.55]">
              {SAID.map(([after, text, from]) => (
                <div key={after + text} className="flex gap-2.5">
                  <span className="shrink-0 text-foreground/30 tabular-nums">
                    {after}
                  </span>
                  <span
                    className={
                      from === "board"
                        ? "text-foreground/90"
                        : "text-foreground/45"
                    }
                  >
                    {text}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </Look.Provider>
  )
}
