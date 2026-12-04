// The boards plugged into this computer, as the app's own process watches them
// (electron/devices.ts): what the project map shows of them.
import * as React from "react"

import type { PluggedBoard } from "@shared/devices-format"

const NONE: PluggedBoard[] = []

/**
 * The boards plugged in, watched for as long as something shows them (`watching`): none
 * while nothing does.
 */
export function usePlugged(watching: boolean): PluggedBoard[] {
  const [boards, setBoards] = React.useState(NONE)
  React.useEffect(() => {
    if (!watching) return
    let stopped = false
    const off = window.cad.devices.onChange((now) => {
      if (!stopped) setBoards(now)
    })
    void window.cad.devices.watch().then((now) => {
      if (!stopped) setBoards(now)
    })
    return () => {
      stopped = true
      off()
      setBoards(NONE)
      void window.cad.devices.rest()
    }
  }, [watching])
  return boards
}
