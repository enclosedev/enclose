// Told at the foot of the view once a project, or a group, is hidden from the sidebar:
// where to show it again, with Undo for at once.
import * as React from "react"
import { EyeOffIcon } from "lucide-react"

import { Floating } from "@/components/floating"
import { Button } from "@/components/ui/button"
import { forgetHidden, useHiddenNotice } from "@/lib/hidden-notice"

/** How long it is told for, unless the pointer is on it. */
const FOR = 8000

/**
 * "Sound speaker is hidden. Show it again in Settings, Account": with Undo, which shows
 * it on the sidebar again. It goes by itself after a while (not while pointed at), or
 * once Undo is pressed.
 */
export function HiddenNotice() {
  const hidden = useHiddenNotice((state) => state.hidden)
  const [held, setHeld] = React.useState(false)
  React.useEffect(() => {
    if (!hidden || held) return
    const timer = setTimeout(forgetHidden, FOR)
    return () => clearTimeout(timer)
  }, [hidden, held])
  if (!hidden) return null
  return (
    <Floating
      // (keyed by when: hiding something else comes up afresh)
      key={hidden.at}
      role="status"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      className="pointer-events-auto flex max-w-[calc(100%-2.5rem)] items-center gap-2.5 py-1.5 pr-1.5 pl-4"
    >
      <EyeOffIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="mr-1 truncate">
        <span className="font-medium">{hidden.name}</span> is hidden. Show it
        again in Settings, Account.
      </span>
      <Button
        size="sm"
        className="shrink-0 rounded-full px-3.5"
        onClick={() => {
          forgetHidden()
          void window.cad.projects.hide(hidden.ids, false)
        }}
      >
        Undo
      </Button>
    </Floating>
  )
}
