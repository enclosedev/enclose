// What a group of projects goes by, written over; or the group hidden from the sidebar:
// see sidebar.tsx.
import * as React from "react"
import { Dialog } from "@base-ui/react/dialog"
import { EyeOffIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useStore } from "@/lib/store"

/** The most letters a group's name can have: as many as a project's. */
const LONGEST = 80

/**
 * A group of projects called something else, asked from its heading in the list: what
 * is written is its name, however the user likes, whatever its projects are called. Or
 * the group hidden from the sidebar, all its projects at once: nothing of them is lost,
 * and they are shown again from Settings, Account, so it is not asked about first.
 */
export function GroupDialog({
  group,
  onClose,
}: {
  group: {
    id: string
    /** what it goes by now */
    name: string
    /** what it has been called by the user, if anything: null for the stand-in */
    named: string | null
  }
  onClose: () => void
}) {
  const hideGroup = useStore((state) => state.hideGroup)
  const [written, setWritten] = React.useState(group.name)
  const said = written.replace(/\s+/g, " ").trim()
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-150 dark:bg-black/60 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <Dialog.Popup
          aria-label="Rename the group"
          className="no-drag fixed top-1/2 left-1/2 z-50 flex w-96 -translate-1/2 flex-col gap-4 rounded-3xl bg-card px-6 pt-6 pb-5 shadow-2xl ring-1 ring-foreground/10 duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0"
        >
          <div className="flex flex-col gap-1.5">
            <Dialog.Title className="text-base font-semibold">
              Rename the group
            </Dialog.Title>
            <Dialog.Description className="text-sm text-balance text-muted-foreground">
              Agents working on projects in this group can see each other's
              files.
            </Dialog.Description>
          </div>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (!said) return
              const named = said.slice(0, LONGEST)
              onClose()
              if (named !== group.named)
                void window.cad.projects.renameGroup(group.id, named)
            }}
          >
            <input
              autoFocus
              type="text"
              aria-label="Group name"
              maxLength={LONGEST}
              spellCheck={false}
              value={written}
              onChange={(event) => setWritten(event.target.value)}
              onFocus={(event) => event.target.select()}
              className="h-10 w-full rounded-4xl border border-input bg-input/30 px-4 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-muted-foreground"
                onClick={() => {
                  onClose()
                  void hideGroup(group.id)
                }}
              >
                <EyeOffIcon data-icon="inline-start" />
                Hide group
              </Button>
              <Dialog.Close render={<Button variant="ghost" />}>
                Cancel
              </Dialog.Close>
              <Button type="submit" disabled={!said}>
                Rename
              </Button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
