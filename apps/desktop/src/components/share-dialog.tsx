// Sharing a group on Enclose Cloud, from its card's menu: asked first, since anybody
// with the link may then have it; how far along it is while it goes; then its link, to
// copy or open, with the code for an Add to Enclose button that leads to it (for a
// website or a README), Update and Stop sharing. Signed out, it signs in first.
// The work is the app's (electron/share.ts): closed, it goes on, and opened again shows
// how far it has got.
import { Dialog } from "@base-ui/react/dialog"
import { NEW_GROUP } from "@shared/api"
import { Check, Link, SquareArrowUpRightExit, SquareText } from "lucide-react"
import * as React from "react"

import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { sizeOf } from "@/lib/model"
import { useStore } from "@/lib/store"

/** How long Copied shows after a copy, ms. */
const COPIED_MS = 1600

/** An Add to Enclose button leading to a share's page: the badge is the server's. */
export function badgeCode(url: string): string {
  const badge = new URL("/badge.svg", url).href
  return `<a href="${url}"><img src="${badge}" alt="Add to Enclose" height="40"></a>`
}

/** The small round buttons at the end of the link. */
const TINY =
  "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"

function Tip({
  label,
  children,
}: {
  label: string
  children: React.ReactElement
}) {
  return (
    <Tooltip disableHoverablePopup>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function ShareDialog() {
  const group = useStore((state) => state.sharing)
  const setSharing = useStore((state) => state.setSharing)
  const projects = useStore((state) => state.projects)
  const account = useStore((state) => state.account)
  const shares = useStore((state) => state.shares)
  const [stopping, setStopping] = React.useState(false)
  /** Which was copied just now: the link or the button's code. */
  const [copied, setCopied] = React.useState<"link" | "code" | null>(null)
  const [trouble, setTrouble] = React.useState<string | null>(null)

  const together = projects.filter((one) => one.group.id === group)
  const name = together[0]?.group.name ?? together[0]?.name ?? NEW_GROUP
  const share = group ? shares.shares[group] : undefined
  const working = shares.working
  const failed = shares.failed?.group === group ? shares.failed.trouble : null

  const copy = React.useCallback(
    (text: string, what: "link" | "code" = "link") => {
      void navigator.clipboard.writeText(text).then(() => {
        setCopied(what)
        setTimeout(() => setCopied(null), COPIED_MS)
      })
    },
    []
  )

  // shared just now, with the dialog open: its link is copied at once
  const wasWorking = React.useRef(false)
  const isWorking = working?.group === group
  React.useEffect(() => {
    if (wasWorking.current && !isWorking && share && !share.takenDown)
      copy(share.url)
    wasWorking.current = isWorking
  }, [isWorking, share, copy])

  const close = () => {
    setSharing(null)
    setStopping(false)
    setTrouble(null)
    void window.cad.shares.dismiss()
  }
  const publish = () => {
    setTrouble(null)
    if (group) void window.cad.shares.publish(group)
  }
  const stop = async () => {
    if (!group) return
    const went = await window.cad.shares.stop(group)
    setStopping(false)
    setTrouble(went)
  }

  const quoted = `“${name}”`
  let title: string
  /** Said right under the title, as one with it. */
  let lead: React.ReactNode = null
  let body: React.ReactNode
  let actions: React.ReactNode

  if (account.state !== "in") {
    const signingIn = account.state === "signing-in"
    title = `Share ${quoted}`
    body = (
      <p>
        {signingIn
          ? "Finish signing in in your browser, then share it from here."
          : "Sharing needs an Enclose account. Create one or sign in, free, then anyone with its link can look at its models and add it to Enclose."}
      </p>
    )
    actions = (
      <>
        <Dialog.Close render={<Button variant="ghost" />}>Not now</Dialog.Close>
        <Button
          disabled={signingIn}
          onClick={() => void window.cad.account.signIn()}
        >
          {signingIn ? "Signing in…" : "Sign in"}
        </Button>
      </>
    )
  } else if (working && working.group !== group) {
    title = `Share ${quoted}`
    body = (
      <p>Another group is being shared. Share this one once it&rsquo;s done.</p>
    )
    actions = <Dialog.Close render={<Button />}>OK</Dialog.Close>
  } else if (working) {
    const { stage, bytes } = working
    const done = bytes.total ? bytes.done / bytes.total : 0
    title = share ? `Publishing ${quoted}` : `Sharing ${quoted}`
    body = (
      <div className="flex flex-col gap-2.5">
        <p>
          {stage === "packing"
            ? "Packing its projects…"
            : stage === "uploading"
              ? `Uploading ${sizeOf(bytes.done) || "0 MB"} of ${sizeOf(bytes.total)}`
              : "Publishing…"}
        </p>
        <div className="h-1 overflow-hidden rounded-full bg-foreground/10">
          <div
            className="h-full rounded-full bg-foreground/70 transition-[width] duration-200"
            style={{
              width: `${Math.round((stage === "publishing" ? 1 : stage === "packing" ? 0.04 : 0.04 + done * 0.92) * 100)}%`,
            }}
          />
        </div>
      </div>
    )
    actions = (
      <Dialog.Close render={<Button variant="ghost" />}>
        Continue in background
      </Dialog.Close>
    )
  } else if (share?.takenDown) {
    title = `${quoted} was taken down`
    body = (
      <p>
        It was reported and taken down. Its page says so, and it can&rsquo;t be
        shared again.
      </p>
    )
    actions = (
      <>
        <Button variant="ghost" onClick={() => void stop()}>
          Forget its link
        </Button>
        <Dialog.Close render={<Button />}>Done</Dialog.Close>
      </>
    )
  } else if (share && stopping) {
    title = `Stop sharing ${quoted}?`
    body = (
      <p>Its link will stop working. Sharing it again gives it a new link.</p>
    )
    actions = (
      <>
        <Button variant="ghost" onClick={() => setStopping(false)}>
          Cancel
        </Button>
        <Button variant="destructive" onClick={() => void stop()}>
          Stop sharing
        </Button>
      </>
    )
  } else if (share) {
    title = `${quoted} is shared`
    lead = (
      <p>
        Anyone with the link can download{" "}
        {together.length === 1 ? "this project" : "its projects"} and add{" "}
        {together.length === 1 ? "it" : "them"} to Enclose.
      </p>
    )
    body = (
      <div className="mb-4 flex h-12 w-full items-center gap-1 rounded-full bg-foreground/5 pr-2 transition-colors has-[>button:first-child:hover]:bg-foreground/8">
        <button
          type="button"
          title="Copy link"
          onClick={() => copy(share.url)}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-full pl-5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {copied === "link" ? (
            <Check className="size-4 shrink-0" />
          ) : (
            <Link className="size-4 shrink-0" />
          )}
          <span className="min-w-0 flex-1 truncate">
            {copied === "link"
              ? "Copied"
              : share.url.replace(/^https?:\/\//, "")}
          </span>
        </button>
        <Tip label={copied === "code" ? "Copied" : "Copy button"}>
          <button
            type="button"
            aria-label="Copy button"
            onClick={() => copy(badgeCode(share.url), "code")}
            className={TINY}
          >
            {copied === "code" ? (
              <Check className="size-4" />
            ) : (
              <SquareText className="size-4" />
            )}
          </button>
        </Tip>
        <Tip label="Open page">
          <button
            type="button"
            aria-label="Open page"
            onClick={() => group && void window.cad.shares.open(group)}
            className={TINY}
          >
            <SquareArrowUpRightExit className="size-4" />
          </button>
        </Tip>
      </div>
    )
    actions = (
      <>
        <Button
          variant="ghost"
          className="mr-auto text-destructive hover:text-destructive"
          onClick={() => setStopping(true)}
        >
          Stop sharing
        </Button>
        <Button className="min-w-28" onClick={publish}>
          Update
        </Button>
      </>
    )
  } else {
    const count = together.length
    title = `Share ${quoted}?`
    body = (
      <p>
        Anyone with the link can look at its models and add{" "}
        {count === 1 ? "it" : `its ${count} projects`} to Enclose, with their
        files. Conversations, history and secrets stay on this computer.
        What&rsquo;s shared counts toward your account&rsquo;s storage.
      </p>
    )
    actions = (
      <>
        <Dialog.Close render={<Button variant="ghost" />}>Cancel</Dialog.Close>
        <Button onClick={publish}>{failed ? "Try again" : "Share"}</Button>
      </>
    )
  }

  const said = !working && (trouble ?? failed)
  return (
    <Dialog.Root
      open={group !== null}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-150 dark:bg-black/60 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <Dialog.Popup className="no-drag fixed top-1/2 left-1/2 z-50 flex w-110 -translate-1/2 flex-col gap-4 rounded-3xl bg-card px-6 pt-6 pb-5 shadow-2xl ring-1 ring-foreground/10 duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0">
          <div className="flex flex-col gap-1">
            <Dialog.Title className="truncate text-base font-semibold">
              {title}
            </Dialog.Title>
            {lead && (
              <div className="text-sm text-balance text-muted-foreground">
                {lead}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-3 text-sm text-muted-foreground">
            {body}
            {said && <p className="text-destructive">{said}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-1">{actions}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
