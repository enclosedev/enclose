// The conversation as it is drawn. What Claude does between saying things is not listed
// thing by thing: each stretch of it is one line, which opens into its steps. What it
// says on the way, before going on to the next step, is kept with them: its answer is
// what it says last. While it is still at work, though, what it says on the way is how
// it can be followed: then the stretch is spelled out (see `spelledOut`).

import type { Doing, ThreadItem } from "@shared/api"

/** One thing Claude did: read a file, ran a command, looked at the viewport. */
export type Step = Extract<ThreadItem, { kind: "tool" }>

/** Something Claude said on its way to the next step, and not as its answer. */
export type Aside = Extract<ThreadItem, { kind: "assistant" }>

/**
 * A stretch of steps, with what Claude said between them, in the order they came. It
 * goes by the first of them.
 */
export type Steps = {
  kind: "steps"
  id: string
  steps: (Step | Aside)[]
  /** how long Claude was at them, in ms, once something has come after them */
  took: number | null
}

export type Block = Exclude<ThreadItem, Step> | Steps

/** The items of a conversation, with every stretch of steps gathered into one. */
export function inBlocks(items: ThreadItem[]): Block[] {
  // a yes that was given has nothing left to show: the step it let through says the rest
  const shown = items.filter(
    (item) => !(item.kind === "permission" && item.state === "allowed")
  )
  // What Claude said and then went on working from was said on the way: a step comes
  // straight after it, or something else said on the way. Told from the end, since it
  // is what follows a thing said that makes it so; until something does, it may be the
  // answer, and is shown as one.
  const aside = new Set<ThreadItem>()
  let next: ThreadItem | undefined
  for (const item of shown.toReversed()) {
    if (
      item.kind === "assistant" &&
      next &&
      (next.kind === "tool" || aside.has(next))
    )
      aside.add(item)
    next = item
  }

  const blocks: Block[] = []
  // when Claude set to work on the stretch of steps that is last so far
  let from = 0
  for (const item of shown) {
    const last = blocks.at(-1)
    if (
      item.kind !== "tool" &&
      !(item.kind === "assistant" && aside.has(item))
    ) {
      if (last?.kind === "steps") last.took = item.at - from
      blocks.push(item)
      continue
    }
    if (last?.kind === "steps") last.steps.push(item)
    else {
      // straight after being asked, Claude was at work from then: thinking is working
      from = last?.kind === "user" ? last.at : item.at
      blocks.push({ kind: "steps", id: item.id, steps: [item], took: null })
    }
  }
  return blocks
}

/**
 * Whether two lists of steps are the same steps, each the very one it was. A stretch is
 * gathered again from the conversation's items whenever any of them changes, and is a
 * new list each time; the items in it are the same until they themselves change.
 */
export function sameSteps(
  a: readonly (Step | Aside)[],
  b: readonly (Step | Aside)[]
): boolean {
  return a.length === b.length && a.every((step, index) => step === b[index])
}

/**
 * A stretch of steps spelled out, as it is shown while Claude is still at it: what it
 * said on the way stands in the conversation, each thing by itself, and the steps
 * between are each a stretch of their own, which knows how long it took once something
 * was said after it. Once the turn is over the stretch is one line again.
 */
export function spelledOut(stretch: Steps): (Steps | Aside)[] {
  const out: (Steps | Aside)[] = []
  // when the stretch that is last so far was set off: when what was said before it was
  let from: number | null = null
  for (const item of stretch.steps) {
    const last = out.at(-1)
    if (item.kind === "assistant") {
      if (last?.kind === "steps" && from !== null) last.took = item.at - from
      out.push(item)
      from = item.at
    } else if (last?.kind === "steps") last.steps.push(item)
    else {
      out.push({ kind: "steps", id: item.id, steps: [item], took: null })
      from ??= item.at
    }
  }
  return out
}

/** A step in the words the conversation has for it: what kind of thing, and on what. */
const inFull = (step: Step) =>
  [step.name, step.detail].filter(Boolean).join(" ")

/** A command that builds the model: the project's model.py, run with Python. */
const BUILDS = /\b(python[\d.]*|uv run)\b[^;&|\n]*\bmodel\.py\b/
/** The most that is said of a step there is no shorter word for, in letters. */
const BRIEF = 40

/**
 * A step in a few words, for where there is room for no more than that (the agent's
 * pointer in the view): what it is doing, and to which file by its name alone. A command
 * is never read out: it is a build of the model, or it is a command.
 */
export function inBrief(step: Step): string {
  const file = step.detail.split(/[\\/]/).pop() ?? ""
  switch (step.name) {
    case "Run":
      return BUILDS.test(step.detail)
        ? "Building the model"
        : "Running a command"
    case "Read":
      return file ? `Reading ${file}` : "Reading"
    case "Edit":
      return file ? `Editing ${file}` : "Editing"
    case "Write":
      // (what is written may be no file: the assembly guide, say)
      return step.detail.includes(" ")
        ? `Writing ${step.detail}`
        : `Writing ${file}`
    case "Search":
      return "Searching the project"
    case "Fetch":
      return "Reading a web page"
    case "Web search":
      return "Searching the web"
    case "Look":
      return "Looking at the model"
    case "Subagent":
      return "Working with a subagent"
  }
  const [line] = inFull(step).split("\n")
  return line.length > BRIEF ? `${line.slice(0, BRIEF - 1).trimEnd()}…` : line
}

/**
 * What Claude is at in a turn that is under way, in a line: the step it is on, in the
 * words the conversation has for it, or the last it took; that it is thinking, between
 * them; that it is writing, once it is saying what came of them; or that it is waiting
 * on the user, or on the API. Nothing, while it has done none of these yet: it has only
 * been asked, and is thinking about that. `say` is how a step is put, where the
 * conversation's words for it are too many (see `inBrief`).
 */
export function atWork(
  items: ThreadItem[],
  doing: Doing | null = null,
  say: (step: Step) => string = inFull
): string | null {
  const last = items.at(-1)
  if (!last) return null
  if (
    last.kind === "permission" ||
    last.kind === "question" ||
    last.kind === "secret"
  )
    return last.state === "pending"
      ? "Waiting for your answer in the conversation"
      : null
  if (doing?.kind === "retrying")
    return `Retrying, attempt ${doing.attempt} of ${doing.of}`
  if (doing?.kind === "compacting") return "Compacting the conversation"
  if (last.kind !== "assistant" && last.kind !== "tool") return null
  if (doing?.kind === "thinking") return "Thinking"
  if (last.kind === "assistant") return "Writing what it found"
  const step =
    items.findLast(
      (item): item is Step => item.kind === "tool" && item.state === "running"
    ) ?? last
  return say(step)
}
