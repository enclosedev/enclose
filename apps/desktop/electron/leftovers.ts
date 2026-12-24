// What an agent leaves running when it is over. An agent making a board in the background
// tries things out as it goes, and starts them in ways that outlive it: on their own,
// several at a time, with nobody left to stop them or to look at what they make. So all
// that one starts carries a mark in its environment, which is handed down from each
// process to those it starts, and is still there once the ones between them have gone;
// and when the agent is over, whatever has the mark is ended.
import { execFile } from "node:child_process"
import fs from "node:fs"

/** The mark: what it is called in the environment. */
export const JOB_MARK = "ENCLOSE_JOB"

/** How long what is asked to end is given to do so before it is made to, ms. */
const GRACE_MS = 1_000
/** How many times what is left is looked for, as one that is ending can start another. */
const LOOKS = 4

/** A process: which it is, which started it, and whether it has the mark. */
export type Running = { pid: number; parent: number; marked: boolean }

/**
 * Which of the processes there are belong to the mark: those that have it, and all they
 * started. macOS does not say what is in the environment of its own tools, its shells
 * among them: so there (`hidden`), what started one that has the mark is taken to have it
 * too, which a shell going round a loop is known by. (The mark comes down from the agent
 * alone, so all that is above one that has it is the agent's as well, up to the app.)
 * Never the app (`own`), what the app was started by, or the system's first process.
 */
export function belonging(
  all: readonly Running[],
  own: number,
  hidden: boolean
): number[] {
  const byPid = new Map(all.map((one) => [one.pid, one]))
  const spared = new Set([0, 1])
  for (let pid = own; !spared.has(pid); pid = byPid.get(pid)?.parent ?? 0)
    spared.add(pid)
  const under = new Map<number, number[]>()
  for (const { pid, parent } of all)
    under.set(parent, [...(under.get(parent) ?? []), pid])

  const found = new Set<number>()
  const down = (pid: number) => {
    if (spared.has(pid) || found.has(pid)) return
    found.add(pid)
    for (const child of under.get(pid) ?? []) down(child)
  }
  for (const { pid, marked } of all) {
    if (!marked) continue
    let top = pid
    for (let above = byPid.get(top)?.parent ?? 0; hidden;) {
      if (spared.has(above) || !byPid.has(above)) break
      top = above
      above = byPid.get(top)?.parent ?? 0
    }
    down(top)
  }
  return [...found]
}

/** What `ps` says of every process, as text: nothing where it cannot be asked. */
const asked = (args: string[]) =>
  new Promise<string>((resolve) =>
    execFile(
      "/bin/ps",
      args,
      { maxBuffer: 64 * 1024 * 1024 },
      (error, stdout) => resolve(error ? "" : stdout)
    )
  )

/**
 * Every process there is, and whether it has the mark. (What else is in their
 * environments is looked at for nothing, and not kept.)
 */
async function running(mark: string): Promise<Running[]> {
  const wanted = `${JOB_MARK}=${mark}`
  const linux = process.platform === "linux"
  const said = await asked(
    linux
      ? ["-axww", "-o", "pid=,ppid="]
      : ["-axEww", "-o", "pid=,ppid=,command="]
  )
  return said.split("\n").flatMap((line) => {
    const [, pid, parent, rest] = /^\s*(\d+)\s+(\d+)(.*)$/.exec(line) ?? []
    if (!pid) return []
    let marked = !linux && ` ${rest} `.includes(` ${wanted} `)
    if (linux)
      try {
        marked = fs
          .readFileSync(`/proc/${pid}/environ`, "utf8")
          .split("\0")
          .includes(wanted)
      } catch {
        // somebody else's, or gone since
      }
    return [{ pid: Number(pid), parent: Number(parent), marked }]
  })
}

const signal = (pid: number, name: NodeJS.Signals) => {
  try {
    process.kill(pid, name)
  } catch {
    // gone already
  }
}

/**
 * End all that was started with the mark `mark`: asked to first, and then made to.
 * Resolves to how many there were. (Nothing is looked for on Windows, which has no ps.)
 */
export async function endLeftovers(mark: string): Promise<number> {
  if (process.platform === "win32") return 0
  const ended = new Set<number>()
  for (let look = 0; look < LOOKS; look++) {
    const left = belonging(
      await running(mark),
      process.pid,
      process.platform === "darwin"
    )
    if (left.length === 0) break
    for (const pid of left) {
      ended.add(pid)
      signal(pid, look === 0 ? "SIGTERM" : "SIGKILL")
    }
    await new Promise((resolve) =>
      setTimeout(resolve, look === 0 ? GRACE_MS : 100)
    )
  }
  return ended.size
}
