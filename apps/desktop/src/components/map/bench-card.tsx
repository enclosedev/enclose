// The Test card, beside a board plugged in on the project map: the firmware's tests for
// the board down one side, Watch first, each run with its play button and stopped with
// the same; and what a run says in a square beside them, as a terminal would show it,
// but only to be read. What it said can be put on the message box, for the agent.
import * as React from "react"
import { Dialog } from "@base-ui/react/dialog"
import { cn } from "cn"

import { WATCHING, type BenchLine, type BenchTest } from "@shared/bench-format"
import { BENCH } from "@shared/map-format"
import { Button } from "@/components/ui/button"
import { runShared, useBench, type BenchRun } from "@/lib/bench"
import { useStore } from "@/lib/store"

/** What marks a part of a card that scrolls itself: the map neither pans nor zooms on it. */
export const SCROLLS = "data-map-scrolls"

/** What a run says, in the monospaced letters the settings have their paths in. */
const MONO = "font-machine"

/** The colour of a line, by who said it: the board, the test's own script, or the app. */
const SAID_BY: Record<BenchLine["from"], string> = {
  board: "text-foreground/90",
  test: "text-(--section)",
  app: "text-foreground/45",
}

/** Stable, where there is no run. */
const NO_LINES: BenchLine[] = []

/** How long after the start of the run a line came: "0:03.2". */
function after(line: BenchLine, start: number) {
  const tenths = Math.max(0, Math.floor((line.at - start) / 100))
  const minutes = Math.floor(tenths / 600)
  const seconds = ((tenths % 600) / 10).toFixed(1).padStart(4, "0")
  return `${minutes}:${seconds}`
}

export function BenchCard({
  projectId,
  firmware,
  tests,
  port,
}: {
  projectId: string
  firmware: string
  tests: BenchTest[]
  /** the board's port, where one board is plugged in to be tested */
  port: string | null
}) {
  const key = `${projectId}\n${firmware}`
  const run = useBench((state) => state.runs[key])
  const start = useBench((state) => state.run)
  const stop = useBench((state) => state.stop)
  const going = run && !run.end ? run.test : null
  const listed = [WATCHING, ...tests]
  return (
    <div className="flex min-h-0 flex-1">
      <ul
        {...{ [SCROLLS]: "" }}
        className="flex min-h-0 flex-col overflow-y-auto border-r border-foreground/10 dark:border-[#232323]"
        style={{ width: BENCH.list }}
      >
        {listed.map((test) => (
          <Test
            key={test.id}
            test={test}
            going={going === test.id}
            disabled={!port}
            onPlay={() =>
              port &&
              void start({
                projectId,
                firmware,
                port,
                test: test.id,
                name: test.name,
              })
            }
            onStop={() => stop(projectId, firmware)}
          />
        ))}
        {tests.length === 0 && (
          <li className="px-3.5 py-3 text-xs leading-snug text-balance text-foreground/45">
            Ask your agent for tests of this board: the LED, a button, the
            sound.
          </li>
        )}
      </ul>
      <Said run={run} projectId={projectId} />
    </div>
  )
}

/**
 * A test in the list: its name, and its play button (or its stop), the whole row
 * pressed to run it or stop it. What it does, and what to do for it, is said where the
 * pointer is on it, and again as it begins to run.
 */
function Test({
  test,
  going,
  disabled,
  onPlay,
  onStop,
}: {
  test: BenchTest
  going: boolean
  disabled: boolean
  onPlay: () => void
  onStop: () => void
}) {
  const broken = test.trouble !== null
  const off = broken || (disabled && !going)
  return (
    <li className="shrink-0 border-b border-foreground/10 dark:border-[#232323]">
      <button
        type="button"
        aria-label={going ? `Stop ${test.name}` : `Run ${test.name}`}
        title={
          broken
            ? `Its file needs fixing: ask your agent. ${test.trouble}`
            : [
                test.about,
                disabled && !going
                  ? "Plug in one board to test it."
                  : test.kind === "script" && !going
                    ? "It runs a script on this computer."
                    : "",
              ]
                .filter(Boolean)
                .join("\n\n")
        }
        aria-disabled={off}
        onClick={() => {
          if (going) onStop()
          else if (!off) onPlay()
        }}
        className={cn(
          "group flex h-11 w-full cursor-pointer items-center gap-2 pr-2.5 pl-3.5 text-left transition-colors outline-none hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.06]",
          going && "bg-foreground/[0.05]",
          off && "cursor-default hover:bg-transparent"
        )}
      >
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-xs",
            broken && "text-attention"
          )}
        >
          {test.name}
        </span>
        <span
          aria-hidden
          className={cn(
            "relative grid size-6 shrink-0 place-items-center rounded-full border border-foreground/10 bg-foreground/5 transition-colors group-hover:bg-foreground/10 dark:border-[#2b2b2b] dark:bg-[#1e1e1e] dark:group-hover:bg-[#2a2a2a]",
            off &&
              "opacity-40 group-hover:bg-foreground/5 dark:group-hover:bg-[#1e1e1e]"
          )}
        >
          {/* (while it runs, a light goes round its edge, fading behind it) */}
          {going && <span className="sweeping" />}
          <svg viewBox="0 0 8 8" className="size-2 fill-current">
            {going ? (
              <rect x="0.5" y="0.5" width="7" height="7" rx="1.25" />
            ) : (
              // (a little right of the middle of its box, as a triangle looks centred)
              <path
                d="M1.6 0.9 L7.4 4 L1.6 7.1 Z"
                stroke="currentColor"
                strokeWidth="1"
                strokeLinejoin="round"
              />
            )}
          </svg>
        </span>
      </button>
    </li>
  )
}

/**
 * What the run says, in a square: kept scrolled to its last line while it is read
 * there, and left where it is while an earlier line is being read.
 */
function Said({
  run,
  projectId,
}: {
  run: BenchRun | undefined
  projectId: string
}) {
  const shareRun = useStore((state) => state.shareRun)
  const say = useStore((state) => state.say)
  const box = React.useRef<HTMLDivElement>(null)
  const atEnd = React.useRef(true)
  const lines = run?.lines ?? NO_LINES
  React.useLayoutEffect(() => {
    const on = box.current
    if (on && atEnd.current) on.scrollTop = on.scrollHeight
    // (at each change of them, not of how many: past the most kept, that stays the same)
  }, [lines])
  const start = lines[0]?.at ?? 0
  return (
    <div
      className="relative flex min-w-0 flex-col bg-(--map-log)"
      style={{ width: BENCH.said }}
    >
      <div
        ref={box}
        {...{ [SCROLLS]: "" }}
        onScroll={(event) => {
          const on = event.currentTarget
          atEnd.current = on.scrollHeight - on.scrollTop - on.clientHeight < 24
        }}
        className={cn(
          "min-h-0 flex-1 cursor-text overflow-y-auto px-3 pt-2.5 pb-11 text-[11px] leading-[1.55] select-text selection:bg-foreground/20 selection:text-foreground",
          MONO
        )}
      >
        {lines.length === 0 ? (
          <p className="grid h-full place-items-center px-6 text-center font-sans text-xs font-normal text-balance text-foreground/40">
            {run
              ? "Starting…"
              : "Press play on a test. What the board says shows here."}
          </p>
        ) : (
          lines.map((line, index) => (
            <div key={index} className="flex gap-2.5">
              <span className="shrink-0 text-foreground/30 tabular-nums">
                {after(line, start)}
              </span>
              {/* (its spaces run into one: what a board lines up for a wide terminal
                  only leaves gaps in a column this narrow. What is put on the message
                  box has them all, as they were said) */}
              <span className={cn("min-w-0 break-words", SAID_BY[line.from])}>
                {line.text.replace(/\s+/g, " ").trim()}
              </span>
            </div>
          ))
        )}
      </div>
      {run && lines.length > 0 && (
        <button
          type="button"
          onClick={() => {
            shareRun(projectId, run.name, runShared(run))
            say("Added to your message")
          }}
          title="Put what this run said on the message box, for your agent"
          className="absolute right-2.5 bottom-2.5 inline-flex h-6 cursor-pointer items-center rounded-full border border-foreground/10 bg-white px-2.5 text-[11px] font-medium shadow-sm transition-colors outline-none hover:bg-[#f0f0f0] focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:border-[#2b2b2b] dark:bg-[#1e1e1e] dark:hover:bg-[#2a2a2a]"
        >
          Add to chat
        </button>
      )}
    </div>
  )
}

/** Keeps a press in the dialog to itself: the map behind would take it for its own. */
const KEEP = {
  onPointerDown: (event: React.PointerEvent) => event.stopPropagation(),
  onDoubleClick: (event: React.MouseEvent) => event.stopPropagation(),
}

/**
 * Asked before a test's script is first run, and again whenever it has changed: it is
 * code the agent wrote, run on this computer.
 */
export function BenchAllow() {
  const asking = useBench((state) => state.asking)
  const answer = useBench((state) => state.answer)
  return (
    <Dialog.Root
      open={asking !== null}
      onOpenChange={(open) => {
        if (!open) answer(false)
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop
          {...KEEP}
          className="fixed inset-0 z-50 bg-black/40 duration-150 dark:bg-black/60 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        />
        <Dialog.Popup
          {...KEEP}
          className="no-drag fixed top-1/2 left-1/2 z-50 flex w-[26rem] -translate-1/2 flex-col gap-4 rounded-3xl bg-card px-6 pt-6 pb-5 shadow-2xl ring-1 ring-foreground/10 duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0"
        >
          <div className="flex flex-col gap-1.5">
            <Dialog.Title className="text-base font-semibold">
              Run {asking ? `“${asking.name}”` : "this test"}?
            </Dialog.Title>
            <Dialog.Description className="text-sm text-balance text-muted-foreground">
              Your agent wrote this test. It runs a script on this computer,
              with the same access you have. You are asked again if it changes.
            </Dialog.Description>
          </div>
          {asking && (
            <div
              className={cn(
                "rounded-xl bg-muted px-3 py-2.5 text-xs leading-relaxed break-all",
                MONO
              )}
              title={asking.folder}
            >
              {asking.command}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Dialog.Close render={<Button variant="ghost" />}>
              Cancel
            </Dialog.Close>
            <Button onClick={() => answer(true)}>Run it</Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
