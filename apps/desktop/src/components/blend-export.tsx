// A Blender file of a project's model, made from the Download menu's Blender: where it
// goes is asked first, and then the agent makes it in a session of its own, apart from
// the project's conversations, shown here as it goes. See makeBlend in electron/threads.ts.
// Put away while it is being made, a pill at the foot of the view says it goes on.
import * as React from "react"
import { Dialog } from "@base-ui/react/dialog"
import { cn } from "cn"
import { DownloadIcon, SquareIcon, TriangleAlertIcon } from "lucide-react"

import { Floating } from "@/components/floating"
import { AtWorkApart } from "@/components/thread"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useStore } from "@/lib/store"
import { duration, useNow } from "@/lib/time"
import type { Project } from "@shared/api"

/** What a file or a folder is called, at the end of where it is. */
const lastOf = (at: string) => at.split(/[\\/]/).pop() || at
/** The folder it is in. */
const folderOf = (at: string) => at.replace(/[\\/][^\\/]*$/, "")

/**
 * Up while `blendShown` says, for the project it says. First, where the file goes, and
 * Export; then what the agent does and says making it, with Stop, until it is made, when
 * the dialog goes and the foot of the view says so. Put away while it is being made, it
 * goes on, and comes up again as it is from the Download menu. Where it was stopped or
 * went wrong, that is shown, with Try again.
 */
export function BlendDialog() {
  const shown = useStore((state) => state.blendShown)
  const project = useStore((state) =>
    shown ? state.projects.find((one) => one.id === shown.projectId) : null
  )
  if (!shown || !project) return null
  // (keyed, so that each time it comes up it begins afresh)
  return (
    <BlendExport
      key={`${shown.projectId}:${shown.name}`}
      project={project}
      name={shown.name}
    />
  )
}

function BlendExport({ project, name }: { project: Project; name: string }) {
  const showBlend = useStore((state) => state.showBlend)
  const makeBlend = useStore((state) => state.makeBlend)
  const making = useStore((state) => state.blends[project.id] ?? null)
  const [chosen, setTarget] = React.useState<{
    at: string
    blender: boolean
  } | null>(null)
  const [refused, setRefused] = React.useState<string | null>(null)
  // what went wrong, or was stopped, is shown only where it ended since this came up
  const [opened] = React.useState(() => Date.now())
  // Brought up again while it is being made, it is not asked where it goes: it goes
  // where it was going, and there again if it is tried again.
  const [already] = React.useState(() => making?.state === "working")
  const target =
    chosen ?? (already && making ? { at: making.at, blender: true } : null)
  React.useEffect(() => {
    if (already) return
    let gone = false
    void window.cad.model.blendTarget(project.id, name).then((found) => {
      if (!gone) setTarget(found)
    })
    return () => {
      gone = true
    }
  }, [project.id, name, already])
  const working = making?.state === "working"
  const ended =
    making &&
    (making.state === "failed" || making.state === "stopped") &&
    (making.ended ?? 0) > opened
      ? making
      : null
  const close = () => showBlend(null)
  const choose = async () => {
    if (!target) return
    const picked = await window.cad.model.pickBlend(target.at)
    if (picked) setTarget({ ...target, at: picked })
  }
  const start = async () => {
    if (!target) return
    setRefused(null)
    const why = await makeBlend(project.id, target.at)
    if (why) setRefused(why)
  }
  const title = working
    ? "Exporting to Blender"
    : ended?.state === "stopped"
      ? "Export stopped"
      : ended
        ? "The Blender file could not be made"
        : "Export to Blender"
  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-150 dark:bg-black/60 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <Dialog.Popup
          aria-label={title}
          className={cn(
            "no-drag fixed top-1/2 left-1/2 z-50 flex max-h-[80vh] -translate-1/2 flex-col gap-4 rounded-3xl bg-card px-6 pt-6 pb-5 shadow-2xl ring-1 ring-foreground/10 duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0",
            working || ended ? "w-[34rem]" : "w-[26rem]"
          )}
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline gap-2">
              <Dialog.Title className="text-base font-semibold">
                {title}
              </Dialog.Title>
              {working && making && <Took since={making.since} />}
            </div>
            {/* (where it goes, and Export, say what there is to say before it begins) */}
            {(working || ended || (target && !target.blender)) && (
              <Dialog.Description className="text-sm text-balance text-muted-foreground">
                {working || ended
                  ? `${lastOf((ended ?? making)!.at)}, by your agent.`
                  : "Blender isn’t on this computer. Install it, then try again."}
              </Dialog.Description>
            )}
          </div>
          {working || ended ? (
            <Doings
              project={project}
              items={(ended ?? making)!.items}
              working={working}
            />
          ) : (
            target?.blender && (
              <div className="flex items-center gap-3 rounded-2xl border bg-foreground/[0.025] py-2 pr-2 pl-4">
                <div className="flex min-w-0 flex-col" title={target.at}>
                  <span className="truncate text-sm font-medium">
                    {lastOf(target.at)}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    in {lastOf(folderOf(target.at))}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto shrink-0"
                  onClick={() => void choose()}
                >
                  Change…
                </Button>
              </div>
            )
          )}
          {refused && (
            <Alert variant="destructive">
              <TriangleAlertIcon />
              <AlertDescription className="text-balance">
                {refused}
              </AlertDescription>
            </Alert>
          )}
          <div className="flex items-center justify-end gap-2">
            {working ? (
              <>
                {/* (it goes on, and is said so once it is made) */}
                <Button variant="ghost" onClick={close}>
                  Hide
                </Button>
                <Button
                  className="bg-destructive text-white hover:bg-destructive/80"
                  onClick={() => void window.cad.model.stopBlend(project.id)}
                >
                  <SquareIcon
                    data-icon="inline-start"
                    className="size-3 fill-current"
                  />
                  Stop
                </Button>
              </>
            ) : target && !target.blender ? (
              <>
                <Dialog.Close render={<Button variant="ghost" />}>
                  Close
                </Dialog.Close>
                <Button
                  nativeButton={false}
                  render={
                    // (opened in the browser, as every link out of the app is)
                    <a
                      href="https://www.blender.org/download/"
                      target="_blank"
                      rel="noreferrer"
                    />
                  }
                >
                  Get Blender
                </Button>
              </>
            ) : (
              <>
                <Dialog.Close render={<Button variant="ghost" />}>
                  {ended ? "Close" : "Cancel"}
                </Dialog.Close>
                <Button disabled={!target} onClick={() => void start()}>
                  {ended ? "Try again" : "Export"}
                </Button>
              </>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/**
 * At the foot of the view, while a Blender file of the project's model is being made and
 * its dialog is put away: that it is, for how long, with Show, which brings the dialog
 * up again as it is, and Stop. What the app was making when the window was opened again
 * is asked for, so that it is said here too.
 */
export function BlendAtWork({ project }: { project: Project }) {
  const making = useStore((state) => state.blends[project.id] ?? null)
  const shown = useStore((state) => state.blendShown?.projectId === project.id)
  const showBlend = useStore((state) => state.showBlend)
  const known = making !== null
  React.useEffect(() => {
    if (known) return
    void window.cad.model.blend(project.id).then((found) => {
      if (found)
        useStore.setState((state) =>
          state.blends[project.id]
            ? {}
            : { blends: { ...state.blends, [project.id]: found } }
        )
    })
  }, [project.id, known])
  if (making?.state !== "working" || shown) return null
  return (
    <Floating
      role="status"
      className="pointer-events-auto flex items-center gap-2.5 py-1.5 pr-1.5 pl-4"
    >
      <DownloadIcon className="size-4 shrink-0" />
      <span
        className="shimmer truncate font-medium text-muted-foreground shimmer-color-foreground"
        title={making.at}
      >
        Exporting to Blender
      </span>
      <Took since={making.since} />
      <Button
        variant="secondary"
        size="sm"
        className="ml-1 rounded-full px-3.5"
        // (by the name it is going to, which the dialog shows as it is)
        onClick={() =>
          showBlend({ projectId: project.id, name: lastOf(making.at) })
        }
      >
        Show
      </Button>
      <Button
        size="sm"
        className="-ml-1 rounded-full bg-destructive px-3.5 text-white hover:bg-destructive/80"
        onClick={() => void window.cad.model.stopBlend(project.id)}
      >
        <SquareIcon data-icon="inline-start" className="size-3 fill-current" />
        Stop
      </Button>
    </Floating>
  )
}

/** How long it has been at it, counting. */
function Took({ since }: { since: number }) {
  const now = useNow(1000)
  return (
    <span className="text-xs text-muted-foreground tabular-nums">
      {duration(now - since)}
    </span>
  )
}

/**
 * What the agent did and said, spelled out as in a conversation, in a box of its own that
 * keeps to the latest of it as it comes, unless scrolled up.
 */
function Doings({
  project,
  items,
  working,
}: {
  project: Project
  items: Parameters<typeof AtWorkApart>[0]["items"]
  working: boolean
}) {
  const box = React.useRef<HTMLDivElement>(null)
  const atFoot = React.useRef(true)
  React.useLayoutEffect(() => {
    const within = box.current
    if (within && atFoot.current) within.scrollTop = within.scrollHeight
  }, [items])
  return (
    <div
      ref={box}
      onScroll={(event) => {
        const within = event.currentTarget
        atFoot.current =
          within.scrollHeight - within.scrollTop - within.clientHeight < 24
      }}
      className="-mx-1.5 flex min-h-24 flex-col gap-3 overflow-y-auto rounded-2xl border bg-foreground/[0.025] px-4.5 py-3"
    >
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">Starting your agent…</p>
      ) : (
        <AtWorkApart items={items} working={working} project={project} />
      )}
    </div>
  )
}
