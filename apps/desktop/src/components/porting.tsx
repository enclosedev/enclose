// What the window says, and all it says, as the app brings the projects from before
// there were packages into them (electron/packages.ts): once, as it opens after it is
// updated.
import * as React from "react"

import { Mark } from "@/components/mark"
import type { Porting as Progress } from "@shared/api"

/** "Porting your projects", with the mark turning over meanwhile, and how far it is. */
export function Porting({ porting }: { porting: Progress }) {
  const [now, setNow] = React.useState(porting)
  React.useEffect(
    () => window.cad.porting.onChange((next) => next && setNow(next)),
    []
  )
  return (
    <div className="relative flex h-svh flex-col items-center justify-center bg-background text-foreground select-none">
      {/* (there is no title bar: this is what the window is moved by) */}
      <div className="drag absolute inset-x-0 top-0 h-10" />
      <Mark moving size={64} />
      <div className="mt-6 text-center text-xl/[1.35]">
        <h1 className="font-bold">Porting your projects</h1>
        <p className="text-foreground/45">Please wait…</p>
      </div>
      {now.total > 1 && (
        <p className="mt-4 text-sm text-muted-foreground tabular-nums">
          {now.done} of {now.total}
        </p>
      )}
    </div>
  )
}
