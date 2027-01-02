// An agent can say which parts of the model it is at work on (its `working_on` tool):
// the ones it took the user to mean, where they spoke of some of the model and not all
// of it. The view then keeps those parts in their colours and draws the rest by their
// lines alone, for as long as the agent's turn lasts, so that what it is at is plain
// to see before it has changed anything.
//
// Here is what is made of its saying so: which parts those are, and which the rest.
import type { ConversationSummary } from "@shared/api"

/** What an agent said it is at work on, in one project. */
export type WorkingOn = {
  /** the parts it is at, by id */
  ids: string[]
  /**
   * The rest of the model as it was when it said so, by id: the parts that are drawn
   * by their lines. A part made since is in neither list, and is drawn as it is.
   */
  rest: string[]
  /** when it said so, ms */
  at: number
}

/** How many of the model's ids an agent is told of, when it gave one that no part has. */
const TOLD_OF = 60

/**
 * What comes of an agent's saying it is at work on `said`, of a model whose parts are
 * `parts`: what the view is to go by (null, where it said none, or every part: there is
 * nothing to set apart), and what the agent is told. Or what is wrong with what it said.
 */
export function workingOnSaid(
  parts: { id: string; label: string }[],
  said: string[],
  at: number
):
  | { ok: true; working: WorkingOn | null; answer: unknown }
  | { ok: false; error: string } {
  const labels = new Map(parts.map((part) => [part.id, part.label]))
  const ids = [...new Set(said)]
  const unknown = ids.filter((id) => !labels.has(id))
  if (unknown.length > 0) {
    const all = parts.map((part) => part.id)
    const told =
      all.length > TOLD_OF
        ? `${all.slice(0, TOLD_OF).join(", ")}, and ${all.length - TOLD_OF} more (the parts tool lists them all)`
        : all.join(", ")
    return {
      ok: false,
      error: `No part of the model has the id ${unknown.map((id) => `"${id}"`).join(", ")}. Nothing was changed in the view. The ids are: ${told}.`,
    }
  }
  if (ids.length === 0)
    return {
      ok: true,
      working: null,
      answer: { showing: "the whole model, in colour" },
    }
  const rest = parts.map((part) => part.id).filter((id) => !ids.includes(id))
  if (rest.length === 0)
    return {
      ok: true,
      working: null,
      answer: {
        showing: "the whole model, in colour",
        note: "Those are all the parts there are, so none is drawn as an outline.",
      },
    }
  return {
    ok: true,
    working: { ids, rest, at },
    answer: {
      inColour: ids.map((id) => labels.get(id) ?? id),
      outlined: rest.length,
    },
  }
}

/**
 * Whether what was said still holds: it does for as long as the turn it was said in
 * lasts, which is one that began before it and is not yet over.
 */
export function stillWorkingOn(
  working: WorkingOn | undefined,
  conversations: Pick<ConversationSummary, "status" | "since">[]
): working is WorkingOn {
  return (
    working !== undefined &&
    conversations.some(
      (c) => c.status !== "idle" && c.since !== null && c.since <= working.at
    )
  )
}

/**
 * The same, with more parts taken to be ones the agent is at: the ones it has changed
 * since. Unchanged where none of them was among the rest.
 */
export function alsoWorkingOn(working: WorkingOn, more: string[]): WorkingOn {
  const moved = more.filter((id) => working.rest.includes(id))
  if (moved.length === 0) return working
  return {
    ...working,
    ids: [...working.ids, ...moved],
    rest: working.rest.filter((id) => !moved.includes(id)),
  }
}
