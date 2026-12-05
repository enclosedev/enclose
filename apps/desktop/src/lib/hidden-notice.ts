// What was just hidden from the sidebar, told for a moment at the foot of the view: see
// components/hidden-notice.tsx.
import { create } from "zustand"

export type Hidden = {
  /** what was hidden, as it is said: a project's name, or a group's */
  name: string
  /** the projects hidden, to be shown again at a click */
  ids: string[]
  /** a group's, all of it, rather than one project */
  group: boolean
  /** when, so that hiding something else says so afresh */
  at: number
}

export const useHiddenNotice = create<{ hidden: Hidden | null }>(() => ({
  hidden: null,
}))

/** Say that these were hidden (the last said is the one told). */
export function noteHidden(hidden: Omit<Hidden, "at">) {
  useHiddenNotice.setState({ hidden: { ...hidden, at: Date.now() } })
}

/** Stop saying it. */
export function forgetHidden() {
  useHiddenNotice.setState({ hidden: null })
}
