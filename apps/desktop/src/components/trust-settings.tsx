import { Dialog } from "@base-ui/react/dialog"
import { ShieldAlertIcon } from "lucide-react"
import * as React from "react"

import type { Project } from "@shared/api"
import { Floating } from "@/components/floating"
import { ClaudeIcon } from "@/components/icons"
import { Button } from "@/components/ui/button"

/**
 * At the foot of the view, for a folder the user opened that has settings for Claude
 * Code of its own: whether the agent is to go by them. Asked once. Until the user says
 * yes it goes by the user's own alone, the folder's being able to run commands with no
 * asking (hooks, servers of tools) and to say what the agent is let do.
 */
export function TrustSettings({ project }: { project: Project }) {
  if (!project.settingsToTrust) return null
  const say = (trusted: boolean) =>
    void window.cad.projects.trustSettings(project.id, trusted)
  return (
    <Floating
      role="status"
      className="pointer-events-auto flex items-center gap-2.5 py-1.5 pr-1.5 pl-4"
    >
      <ClaudeIcon className="size-4 shrink-0" />
      <span
        className="mr-1 truncate"
        title="Its .claude settings can run commands without asking. Until you trust them, Claude Code goes by your own settings alone."
      >
        This folder has Claude Code settings of its own
      </span>
      {/* as a newer agent is offered: leaving them out first, trusting them last */}
      <div className="flex items-center gap-1">
        <Button
          variant="secondary"
          size="sm"
          className="rounded-full px-3.5"
          onClick={() => say(false)}
        >
          Ignore them
        </Button>
        <Button
          size="sm"
          className="rounded-full px-3.5"
          onClick={() => say(true)}
        >
          Trust this folder's settings
        </Button>
      </div>
    </Floating>
  )
}

/**
 * At the foot of the view, for a project that came from an Enclose file, which may be
 * anybody's: nothing of it is built or run, and no agent works in it, until the user
 * trusts it. The model is there to look at meanwhile. Learn more says why, in plain
 * words, in the app's own dialog; the first message sent asks again.
 */
export function TrustCode({ project }: { project: Project }) {
  const [explaining, setExplaining] = React.useState(false)
  if (!project.codeToTrust) return null
  const trust = () => void window.cad.projects.trustCode(project.id, "now")
  return (
    <Floating
      role="status"
      className="pointer-events-auto flex items-center gap-2.5 py-1.5 pr-1.5 pl-4"
    >
      <ShieldAlertIcon className="size-4 shrink-0" />
      <span className="mr-1 truncate">File created by another user</span>
      <div className="flex items-center gap-1">
        <Button
          variant="secondary"
          size="sm"
          className="rounded-full px-3.5"
          onClick={() => setExplaining(true)}
        >
          Learn more
        </Button>
        {/* (pressed, it is the user's say-so: nothing more is asked) */}
        <Button size="sm" className="rounded-full px-3.5" onClick={trust}>
          Trust project
        </Button>
      </div>
      <Dialog.Root open={explaining} onOpenChange={setExplaining}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-150 dark:bg-black/60 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
          <Dialog.Popup className="no-drag fixed top-1/2 left-1/2 z-50 flex w-96 -translate-1/2 flex-col gap-4 rounded-3xl bg-card px-6 pt-6 pb-5 shadow-2xl ring-1 ring-foreground/10 duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0">
            <Dialog.Title className="text-base font-semibold">
              Why is this project not trusted yet?
            </Dialog.Title>
            <div className="flex flex-col gap-3 text-sm text-muted-foreground">
              <p>
                This project was made by someone else and shared with you as an
                Enclose file.
              </p>
              <p>
                A project holds instructions that your computer carries out when
                the design is built, changed or tested. Most projects are
                harmless, but one from someone you don&rsquo;t know could do
                something you never asked for.
              </p>
              <p>
                Until you trust it, you can look at the model as much as you
                like, but Enclose won&rsquo;t build it, change it or test it.
                Trust it if you know the person who shared it.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Dialog.Close render={<Button variant="ghost" />}>
                Not now
              </Dialog.Close>
              <Button
                onClick={() => {
                  setExplaining(false)
                  trust()
                }}
              >
                Trust project
              </Button>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </Floating>
  )
}
