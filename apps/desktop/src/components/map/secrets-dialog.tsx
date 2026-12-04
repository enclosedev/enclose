import * as React from "react"
import { cn } from "cn"
import { Dialog } from "@base-ui/react/dialog"
import { KeyRoundIcon, Trash2Icon } from "lucide-react"

import type { KeptSecret } from "@shared/secrets-format"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

/** A board's USB serial number, shortened, as it is listed. */
const shortSerial = (serial: string) =>
  serial.length > 12 ? `…${serial.slice(-8)}` : serial

/**
 * A firmware's secrets, in a dialog its button opens: each by its name and whom it is
 * for, never what is in it, with a bin that takes it away. The agent asks for them in
 * the conversation, where the user pastes each into a box of its own.
 */
export function SecretsDialog({
  projectId,
  firmware,
  button,
  keep,
}: {
  projectId: string
  firmware: string
  /** what the card's own buttons look like */
  button: string
  /** what keeps a press inside from moving the map */
  keep: {
    onPointerDown: (event: React.PointerEvent) => void
    onDoubleClick: (event: React.MouseEvent) => void
  }
}) {
  const [open, setOpen] = React.useState(false)
  const [kept, setKept] = React.useState<KeptSecret[] | null>(null)
  const [unavailable, setUnavailable] = React.useState<string | null>(null)
  /** the one whose bin was pressed once: pressed again, it is taken away */
  const [removing, setRemoving] = React.useState<string | null>(null)

  const read = () =>
    void window.cad.secrets.list(projectId).then((listed) => {
      setKept(listed.kept.filter((one) => one.firmware === firmware))
      setUnavailable(listed.unavailable)
    })

  const keyOf = (one: KeptSecret) => `${one.name} ${one.board ?? ""}`
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(now) => {
        setOpen(now)
        // (read afresh each time it opens)
        if (!now) return
        setRemoving(null)
        read()
      }}
    >
      <Tooltip disableHoverablePopup>
        <TooltipTrigger
          render={
            <Dialog.Trigger
              render={
                <button
                  type="button"
                  className={cn(button, "w-9 shrink-0")}
                  aria-label="Secrets"
                />
              }
            />
          }
        >
          <KeyRoundIcon />
        </TooltipTrigger>
        {!open && <TooltipContent>Secrets</TooltipContent>}
      </Tooltip>
      <Dialog.Portal>
        <Dialog.Backdrop
          {...keep}
          className="fixed inset-0 z-50 bg-black/40 duration-150 dark:bg-black/60 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        />
        <Dialog.Popup
          {...keep}
          className="no-drag fixed top-1/2 left-1/2 z-50 flex h-[26rem] w-96 -translate-1/2 flex-col rounded-3xl bg-card pt-6 shadow-2xl ring-1 ring-foreground/10 duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0"
        >
          <Dialog.Title className="px-6 text-base font-semibold">
            Secrets
          </Dialog.Title>
          <Dialog.Description className="px-6 pt-1 pb-3 text-xs text-muted-foreground">
            Kept encrypted on this computer and sent to the board over USB,
            never in the project.
          </Dialog.Description>
          {kept === null ? null : unavailable || kept.length === 0 ? (
            <div className="flex flex-1 items-center px-6 pb-10 text-center text-sm text-balance text-muted-foreground">
              {unavailable ??
                "No secrets kept yet. When this firmware needs one, such as a Wi-Fi password or a key, your agent asks for it in the conversation."}
            </div>
          ) : (
            <>
              <ScrollArea className="min-h-0 flex-1">
                <ul className="flex flex-col px-3 pb-3">
                  {kept.map((one) => (
                    <li
                      key={keyOf(one)}
                      className="flex items-center justify-between gap-3 rounded-2xl py-2 pr-2 pl-3 hover:bg-foreground/5"
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-machine text-sm">
                          {one.name}
                        </span>
                        <span
                          className="truncate text-xs text-muted-foreground"
                          title={
                            one.board
                              ? `The board with USB serial number ${one.board}`
                              : undefined
                          }
                        >
                          {one.board
                            ? `One board · ${shortSerial(one.board)}`
                            : "Every board"}
                        </span>
                      </span>
                      <button
                        type="button"
                        className={cn(
                          button,
                          "h-8 shrink-0",
                          removing === keyOf(one)
                            ? "px-3 text-destructive"
                            : "w-8"
                        )}
                        aria-label={`Remove ${one.name}`}
                        onClick={() => {
                          if (removing !== keyOf(one))
                            return setRemoving(keyOf(one))
                          void window.cad.secrets
                            .remove(projectId, firmware, one.name, one.board)
                            .then(read)
                          setRemoving(null)
                        }}
                      >
                        {removing === keyOf(one) ? "Remove" : <Trash2Icon />}
                      </button>
                    </li>
                  ))}
                </ul>
              </ScrollArea>
              <div className="border-t border-foreground/10 px-6 py-3 text-xs text-muted-foreground dark:border-[#232323]">
                One removed is taken off a board the next time your agent sends
                it its secrets.
              </div>
            </>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
