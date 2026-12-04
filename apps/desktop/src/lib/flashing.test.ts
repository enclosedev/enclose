import { beforeEach, describe, expect, it } from "vitest"

import type { ConversationSummary } from "@shared/api"
import { flashingStill, flashKey, useFlashing } from "./flashing"

const conversation = (
  more: Partial<ConversationSummary> = {}
): ConversationSummary => ({
  id: "a",
  title: "a",
  name: null,
  version: 1,
  main: false,
  onCard: false,
  provider: "claude",
  status: "idle",
  since: null,
  away: 0,
  doing: null,
  context: null,
  lastMessage: null,
  gist: null,
  failed: false,
  updatedAt: 0,
  askedAt: null,
  queued: [],
  versioning: false,
  job: null,
  lastJob: null,
  ...more,
})

describe("a firmware's Flash, once pressed", () => {
  beforeEach(() => useFlashing.setState({ asked: {} }))

  it("is kept by its project and firmware, with which of its cards asked", () => {
    const key = flashKey("speaker", "talk-speaker")
    useFlashing.getState().begin(key, true)
    expect(useFlashing.getState().asked[key]).toMatchObject({
      draft: true,
      what: "flash",
    })
    // a draft's Merge is kept the same way, as the one pressed
    useFlashing.getState().begin(key, true, "merge")
    expect(useFlashing.getState().asked[key]).toMatchObject({ what: "merge" })
    expect(
      useFlashing.getState().asked[flashKey("mic", "talk-speaker")]
    ).toBeUndefined()
    useFlashing.getState().end(key)
    expect(useFlashing.getState().asked).toEqual({})
  })

  it("is still being done while the turn it began is under way, waiting on the user too", () => {
    const asked = { at: 100_000, draft: true, what: "flash" as const }
    // the turn has not had time to begin
    expect(flashingStill(asked, [conversation()], 101_000)).toBe(true)
    // it never did
    expect(flashingStill(asked, [conversation()], 120_000)).toBe(false)
    // under way, minutes later: at work, or asking how to go on
    const turn = (status: ConversationSummary["status"]) =>
      conversation({ status, since: 100_400 })
    expect(flashingStill(asked, [turn("working")], 400_000)).toBe(true)
    expect(flashingStill(asked, [turn("asking")], 400_000)).toBe(true)
    // over
    expect(flashingStill(asked, [turn("idle")], 400_000)).toBe(false)
    // a turn that began long before it was asked is another's
    expect(
      flashingStill(
        asked,
        [conversation({ status: "working", since: 10_000 })],
        400_000
      )
    ).toBe(false)
    expect(flashingStill(undefined, [turn("working")], 400_000)).toBe(false)
  })
})
