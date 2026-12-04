import * as React from "react"
import { cn } from "cn"
import { EyeIcon, EyeOffIcon, LockIcon } from "lucide-react"

import type { Project, ThreadItem } from "@shared/api"
import { secretValueProblem } from "@shared/secrets-format"
import { REACH } from "@/components/steps"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

/**
 * A secret a firmware reads, asked for by the agent: a box to paste it in, which the app
 * keeps, encrypted on this computer, and sends to the board over USB. What is put in goes
 * to the app alone: the agent hears only that it was kept, and it is never shown again.
 * What the agent wrote of it (`about`) is shown with what the app says itself, which no
 * agent can change: what a secret is for, and what the app does with it.
 */
export function SecretCard({
  item,
  project,
}: {
  item: Extract<ThreadItem, { kind: "secret" }>
  project: Project
}) {
  const [value, setValue] = React.useState("")
  const [shown, setShown] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [wrong, setWrong] = React.useState<string | null>(null)
  const scope = item.board
    ? `For the board on ${item.board} alone`
    : `For every board of ${item.firmware}`

  const card = cn(
    "flex flex-col rounded-2xl bg-card py-3.5 ring-1 ring-foreground/10",
    REACH
  )
  if (item.state !== "pending")
    return (
      <div className={cn(card, "gap-1")}>
        <span className="text-sm text-muted-foreground">{item.about}</span>
        <span className="flex items-center gap-1.5 text-sm font-medium">
          {item.state === "kept" && (
            <LockIcon size={13} absoluteStrokeWidth strokeWidth={1.25} />
          )}
          {item.state === "kept" ? `${item.name} kept` : "Skipped"}
        </span>
      </div>
    )

  const keep = async () => {
    const problem = secretValueProblem(value)
    if (problem) return setWrong(problem)
    setSending(true)
    const kept = await window.cad.thread
      .keepSecret(project.id, item.id, value)
      .catch((error: unknown) => ({ ok: false as const, why: String(error) }))
    setSending(false)
    if (kept.ok) setValue("")
    else setWrong(kept.why)
  }

  return (
    <form
      className={cn(card, "gap-3")}
      onSubmit={(event) => {
        event.preventDefault()
        void keep()
      }}
    >
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">{item.about}</span>
        <span className="text-xs text-muted-foreground">
          {item.name} · {scope}
        </span>
        <span className="text-xs text-muted-foreground">
          {item.readBy?.length
            ? `Read by ${item.readBy.join(", ")}.`
            : "No code of the firmware reads it yet."}
        </span>
        {/* (said by the app, whatever the agent asked: what it is put in for) */}
        <span className="text-xs text-muted-foreground">
          Only what this firmware needs, such as a Wi-Fi password or a device's
          key. Never a password to one of your accounts.
        </span>
      </div>
      <div className="relative">
        <Input
          type={shown ? "text" : "password"}
          aria-label={item.name}
          placeholder="Paste it here"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          disabled={sending}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setWrong(null)
          }}
          className="h-9 rounded-xl pr-9 pl-3 font-machine"
        />
        <button
          type="button"
          aria-label={shown ? "Hide it" : "Show it"}
          onClick={() => setShown(!shown)}
          className="absolute inset-y-0 right-0 grid w-9 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground"
        >
          {shown ? (
            <EyeOffIcon size={14} absoluteStrokeWidth strokeWidth={1.25} />
          ) : (
            <EyeIcon size={14} absoluteStrokeWidth strokeWidth={1.25} />
          )}
        </button>
      </div>
      {wrong && <div className="text-xs text-destructive">{wrong}</div>}
      <div className="text-xs text-muted-foreground">
        Kept encrypted on this computer and sent only to the board, over USB.
        The app never shows it to your agent, but your agent writes the code
        that uses it.
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" disabled={sending || !value}>
          Save
        </Button>
        <Button
          size="sm"
          type="button"
          variant="ghost"
          disabled={sending}
          onClick={() => void window.cad.thread.skipSecret(project.id, item.id)}
        >
          Skip
        </Button>
      </div>
    </form>
  )
}
