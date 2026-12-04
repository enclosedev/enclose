// The firmware the agent was asked to write to a board with the Flash button of one of
// its cards on the project map, or to release with a draft's Merge, for as long as the
// turn that asks it is under way: the button waits meanwhile, and its card is the one the
// agent is at work on, whatever it is doing to get there (porting the code first, say).
import { create } from "zustand"

import type { ConversationSummary } from "@shared/api"

/**
 * What was asked: when (ms), with the button of which of the firmware's cards, and which
 * button: Flash, or a draft's Merge.
 */
export type Flashing = { at: number; draft: boolean; what: "flash" | "merge" }

/** How long after it was asked the turn is given to begin, ms. */
const BEGINS_MS = 8000
/** How far before it was asked a turn may say it began, the clocks being two, ms. */
const SLACK_MS = 5000

export const flashKey = (project: string, firmware: string) =>
  `${project}\n${firmware}`

export const useFlashing = create<{
  asked: Record<string, Flashing>
  begin(key: string, draft: boolean, what?: Flashing["what"]): void
  end(key: string): void
}>((set) => ({
  asked: {},
  begin: (key, draft, what = "flash") =>
    set((state) => ({
      asked: { ...state.asked, [key]: { at: Date.now(), draft, what } },
    })),
  end: (key) =>
    set((state) => {
      const { [key]: gone, ...asked } = state.asked
      return gone ? { asked } : state
    }),
}))

/**
 * Whether what was asked is still being done: the turn it began is under way in one of
 * the project's conversations (waiting on the user too), or has not had time to begin.
 */
export function flashingStill(
  asked: Flashing | undefined,
  conversations: readonly ConversationSummary[],
  now: number
): boolean {
  if (!asked) return false
  if (now - asked.at < BEGINS_MS) return true
  return conversations.some(
    (one) =>
      one.status !== "idle" &&
      one.since !== null &&
      one.since >= asked.at - SLACK_MS
  )
}
