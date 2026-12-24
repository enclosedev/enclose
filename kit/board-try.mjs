// Tries out how a circuit board routes, for Enclose (https://enclose.dev), before it is
// built.
//
// This file belongs to Enclose: run it from where the app keeps it, and do not copy it
// into a project.
//
//     node /path/to/kit/board-try.mjs pcb/main.circuit.tsx [another.tsx ...]
//
// By itself it tries the board as its file is. Given other files after it, each is tried
// in the place of the board's own, with all else that is in pcb/ beside it: ways the board
// might be, written anywhere out of the project. Nothing in the project is changed.
//
// It says of each whether it routed, and if not, which connection the router stopped at.
// The schematic, the 3D and the files to order by are left out, which a build makes.
//
// Routing a crowded board can take a computer hours and fill its disk, and try after try
// of it seldom ends well: where a board jams in one place after another it wants more
// room, and not another try. So:
//
// - no more than two are routed at once (one, where there is little memory), and after
//   whatever else the computer is doing;
// - they are routed in the same two folders each time, and only the best is kept;
// - each has so many minutes, and a board has so many tries, and minutes, before
//   something about it has to change (`--changed "what"`), and that only so many times.
//
//     --minutes 5         how long each is given, where that is less than it would be
//     --changed "..."     what is different about the board now, for it to be tried afresh
//
// It ends with 0 where one routed, 1 where none did, and 2 where nothing was tried.
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { planesOf } from "./board-planes.mjs"
import { endRunning, tscircuitIn, withoutSchematic } from "./board-run.mjs"

/** How many are tried, and for how long all told, before the board has to change, min. */
const TRIES = 10
const MINUTES = 45
/** How long one is given at the most, min. */
const EACH = 15
/** How many times over that is had, the board changed each time. */
const ROUNDS = 3
/** How long what was tried is remembered for a board that is in no agent's care, ms. */
const REMEMBERED_MS = 3 * 60 * 60_000
/** The least memory that two are routed at once with: each can take 4 GB. */
const ROOM_FOR_TWO = 24 * 1024 ** 3
/** How much of what tscircuit keeps for itself in a folder is let be there. */
const MOST_KEPT = 300 * 1024 ** 2
/** How many of the faults of one are said, and how much of each. */
const SAID = 8
const SAID_LENGTH = 240

const ENDING = ".circuit.tsx"

const refuse = (why) => {
  console.error(why)
  process.exit(2)
}

// What was asked.
const others = []
let given = null
let changed = null
let each = EACH
const args = process.argv.slice(2)
while (args.length > 0) {
  const one = args.shift()
  if (one === "--changed") {
    changed = args.shift()?.trim()
    if (!changed) refuse('Say what changed: --changed "six layers, not four".')
  } else if (one === "--minutes") {
    each = Math.min(EACH, Number(args.shift()))
    if (!(each > 0)) refuse("Say how many minutes each is given: --minutes 5.")
  } else if (one.startsWith("--")) refuse(`There is no ${one}.`)
  else if (given === null) given = one
  else others.push(one)
}
if (!given?.endsWith(ENDING))
  refuse(`Say which board to try: node board-try.mjs pcb/<name>${ENDING}`)
for (const one of [given, ...others])
  if (!fs.existsSync(one)) refuse(`There is no ${one}.`)
const file = path.resolve(given)
const name = path.basename(file).slice(0, -ENDING.length)
const folder = path.dirname(file)

// Where it is all done: the same place each time, out of the project.
const top = path.join(
  os.tmpdir(),
  "enclose-boards",
  `${createHash("sha1").update(folder).digest("hex").slice(0, 12)}-tries-${name}`
)
const kept = path.join(top, "best")
const keptRoutes = path.join(kept, "routes")
fs.mkdirSync(kept, { recursive: true })

// One at a time: two of these at once would be four boards routed at once.
const lock = path.join(top, "running")
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === "EPERM"
  }
}
try {
  const by = Number(fs.readFileSync(lock, "utf8"))
  if (by > 0 && alive(by))
    refuse(
      "This board is being tried already: wait for that to end, and read what it says."
    )
} catch {
  // nothing is
}
fs.writeFileSync(lock, String(process.pid))
process.on("exit", () => fs.rmSync(lock, { force: true }))
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => {
    endRunning()
    process.exit(1)
  })

// What has been tried of it so far, by the same agent at the same work (which the app
// marks: see electron/leftovers.ts), or else lately.
const ledger = path.join(top, "tries.json")
const job = process.env.ENCLOSE_JOB ?? null
let past = null
try {
  past = JSON.parse(fs.readFileSync(ledger, "utf8"))
} catch {
  // nothing has
}
if (
  !past ||
  past.job !== job ||
  (job === null && Date.now() - past.at > REMEMBERED_MS)
) {
  past = { job, at: Date.now(), rounds: [], best: null }
  fs.rmSync(kept, { recursive: true, force: true })
  fs.mkdirSync(kept, { recursive: true })
}
const remember = () => {
  past.at = Date.now()
  fs.writeFileSync(`${ledger}.part`, JSON.stringify(past, null, 2))
  fs.renameSync(`${ledger}.part`, ledger)
}
const fresh = (why) => past.rounds.push({ why, took: 0, tries: [] })
if (past.rounds.length === 0) fresh(changed)
else if (changed) {
  if (past.rounds.length >= ROUNDS)
    refuse(
      `This board has been changed and tried afresh ${ROUNDS - 1} times, which is as many as it is given.\n\n${leftOff()}`
    )
  fresh(changed)
}
const round = past.rounds.at(-1)
const minutesLeft = () => MINUTES - round.took / 60_000
if (round.tries.length >= TRIES || minutesLeft() < 1) refuse(spent())

/** What to do once a board has had its tries. */
function spent() {
  const had = `This board has had ${round.tries.length} tries, and ${Math.round(round.took / 60_000)} minutes of routing, and has not routed: more of the same will not do it.`
  if (past.rounds.length >= ROUNDS) return `${had}\n\n${leftOff()}`
  return `${had}

${bestSaid()}Change what stands in its way, and not only where parts are by a little:
  - more layers: four in place of two, six in place of four;
  - a bigger board, or fewer parts on it, or parts on both sides;
  - a part whose pins are further apart, or come out on the side they are wanted;
  - which pin does what, where that can be chosen, so that fewer wires cross.
Then try it again, saying what changed: --changed "six layers, not four". That can be done ${ROUNDS - past.rounds.length === 1 ? "once more" : `${ROUNDS - past.rounds.length} times more`}. Where the board may not be changed so, leave it unfinished, and say what is left and what would free it.`
}

/** What to do where it is not to be tried any more. */
function leftOff() {
  return `${bestSaid()}Stop here: leave the board unfinished, and say in your reply which connections are left, what was tried, and what would free them, for the user to choose from.`
}

function bestSaid() {
  if (!past.best) return ""
  return `The best of them, ${past.best.label}: ${past.best.said}\n(It is kept in ${path.join(kept, `${name}${ENDING}`)}.${routesSaid()})\n\n`
}

/** Where what the best one's finished phases laid is, if any of it was saved. */
function routesSaid() {
  return fs.existsSync(keptRoutes)
    ? ` What its finished phases laid is in ${keptRoutes}.`
    : ""
}

/**
 * Keep the routes of each phase that was finished, which tscircuit leaves in its own
 * folder as a phase takes them (`pcbTracePaths`), by which phase it was: phase-0.json.
 */
function keepRoutes(own) {
  fs.rmSync(keptRoutes, { recursive: true, force: true })
  const left = path.join(own, "autorouting-artifacts")
  if (!fs.existsSync(left)) return
  for (const file of fs.readdirSync(left, { recursive: true })) {
    const of = /-phase-(\w+)-order-\d+(-stage-\d+)?\.pcb-trace-paths\.json$/.exec(file)
    if (!of) continue
    fs.mkdirSync(keptRoutes, { recursive: true })
    fs.copyFileSync(
      path.join(left, file),
      path.join(keptRoutes, `phase-${of[1]}${of[2] ?? ""}.json`)
    )
  }
}

/** All that is in the board's folder but its own file and what was built, as one hash. */
function besideHash() {
  const hash = createHash("sha1")
  const into = (at) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const whole = path.join(at, entry.name)
      if (entry.name.startsWith(".") || whole === file) continue
      if (whole === path.join(folder, "build") || entry.name.endsWith(".board.json")) continue
      if (entry.isDirectory()) into(whole)
      else hash.update(path.relative(folder, whole)).update(fs.readFileSync(whole))
    }
  }
  into(folder)
  return hash.digest("hex")
}

/** How much there is in a folder, in bytes. */
function sizeOf(at) {
  if (!fs.existsSync(at)) return 0
  return fs
    .readdirSync(at, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .reduce((sum, entry) => sum + fs.statSync(path.join(entry.parentPath ?? entry.path, entry.name)).size, 0)
}

const clipped = (text) => {
  const line = text.replace(/\s*\(capacity-autorouter@[^)]*\)/g, "").replace(/\s+/g, " ").trim()
  return line.length > SAID_LENGTH ? `${line.slice(0, SAID_LENGTH)}…` : line
}

/** What is wrong with a board as tscircuit made it, by the names of its parts. */
function faultsOf(circuit) {
  const names = new Map(
    circuit
      .filter((one) => one.type === "source_component")
      .map((one) => [one.source_component_id, one.name])
  )
  const parts = new Map(
    circuit
      .filter((one) => one.type === "pcb_component")
      .map((one) => [one.pcb_component_id, names.get(one.source_component_id)])
  )
  return circuit
    .filter((one) => one.type.endsWith("_error"))
    .map((one) => ({
      type: one.type,
      said: clipped(
        String(one.message ?? one.type).replace(
          /pcb_component_\d+/g,
          (id) => parts.get(id) ?? id
        )
      ),
    }))
}

/**
 * How one came out: `rank` is how good that is, against the others (whether it routed,
 * then how much of it did, then how little the router was stopped by), and `said` is it in
 * words. `counts` is whether it was a try at all: one that never got to its routing, for
 * a mistake in its file or parts on top of each other, was not.
 */
function outcomeOf({ heard, circuit, late, minutes }) {
  const { phase, phases, routed, share, stopped } = heard
  const faults = circuit ? faultsOf(circuit) : []
  // (its planes too, which tscircuit says nothing of: once it has all of its wires)
  if (circuit && phase > 0 && stopped === null && !late)
    faults.push(...planesOf(circuit).map((said) => ({ type: "planes", said })))
  const list = (some) =>
    some
      .slice(0, SAID)
      .map((one) => `\n    - ${one.said}`)
      .join("") + (some.length > SAID ? `\n    - and ${some.length - SAID} more` : "")
  const where = `in phase ${phase} of ${phases}`
  if (late)
    return {
      counts: phase > 0,
      rank: [0, routed, -Infinity],
      said: phase > 0
        ? `not done in its ${minutes} minutes: ${where}, ${Math.round(share * 100)}% of the way through a part of it.`
        : `not begun to be routed in its ${minutes} minutes.`,
    }
  if (stopped !== null) {
    const stuck = /No path for (\d+)/.exec(stopped)
    return {
      counts: true,
      rank: [0, routed, stuck ? -Number(stuck[1]) : -1e6],
      said: `the router stopped ${where}: ${clipped(stopped)}`,
    }
  }
  if (!circuit || phase === 0) {
    const why = faults.length ? list(faults) : list(heard.wrong.map((said) => ({ said })))
    return {
      counts: false,
      rank: null,
      said: `never got to its routing (this is not counted as a try):${why}`,
    }
  }
  if (faults.length > 0)
    return {
      counts: true,
      rank: [1, -faults.length, 0],
      said: `routed, with ${faults.length} to mend:${list(faults)}`,
    }
  return { counts: true, rank: [2, 0, 0], said: "routed, with nothing wrong." }
}

const better = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

/** Try one in one of the folders: resolves to how it came out. */
async function tried(slot, { label, source }, minutes) {
  const work = path.join(top, `try-${slot}`)
  const own = path.join(work, ".tscircuit")
  fs.mkdirSync(work, { recursive: true })
  for (const entry of fs.readdirSync(work))
    if (!entry.startsWith("."))
      fs.rmSync(path.join(work, entry), { recursive: true, force: true })
  fs.rmSync(path.join(own, "autorouting-artifacts"), { recursive: true, force: true })
  if (sizeOf(own) > MOST_KEPT) fs.rmSync(own, { recursive: true, force: true })
  for (const entry of fs.readdirSync(folder))
    if (entry !== "build" && !entry.startsWith("."))
      fs.cpSync(path.join(folder, entry), path.join(work, entry), { recursive: true })
  fs.writeFileSync(path.join(work, `${name}${ENDING}`), source)

  const { tsci, giveOwnTscircuit } = tscircuitIn(work)
  giveOwnTscircuit(withoutSchematic)
  const heard = { phase: 0, phases: 0, routed: 0, share: 0, stopped: null, wrong: [] }
  let going = 0
  const listen = (line) => {
    if (/error|cannot|unexpected|not found/i.test(line) && heard.wrong.length < 4)
      heard.wrong.push(clipped(line))
    const at = /phase (\d+)\/(\d+) (start|progress|done|error)\b(.*)/.exec(line)
    if (!at) return
    const [, phase, phases, what, rest] = at
    heard.phase = Number(phase)
    heard.phases = Number(phases)
    if (what === "start") {
      going = Number(/\bconnections=(\d+)/.exec(rest)?.[1] ?? 0)
      heard.share = 0
    }
    if (what === "progress")
      heard.share = Number(/\bprogress=(\d+(?:\.\d+)?)%/.exec(rest)?.[1] ?? 0) / 100
    if (what === "done") heard.routed += going
    if (what === "error") heard.stopped = rest.replace(/^ after [\d.]+m?s:\s*/, "")
  }
  let late = false
  let timer
  const began = Date.now()
  await tsci(
    ["build", `${name}${ENDING}`, "--ignore-warnings", "--autorouter-debug"],
    listen,
    true,
    (child) => {
      try {
        os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL)
      } catch {
        // it is routed as anything else is
      }
      timer = setTimeout(() => {
        late = true
        child.kill("SIGKILL")
      }, minutes * 60_000)
    }
  )
  clearTimeout(timer)
  const made = path.join(work, "dist", name, "circuit.json")
  let circuit = null
  if (!late)
    try {
      circuit = JSON.parse(fs.readFileSync(made, "utf8"))
    } catch {
      // none was written
    }
  const outcome = outcomeOf({ heard, circuit, late, minutes: Math.round(minutes * 10) / 10 })
  // the best is kept, in the place of the one that was
  if (outcome.rank && (!past.best || better(outcome.rank, past.best.rank))) {
    past.best = { label, rank: outcome.rank, said: outcome.said }
    fs.writeFileSync(path.join(kept, `${name}${ENDING}`), source)
    if (circuit) fs.copyFileSync(made, path.join(kept, `${name}.circuit.json`))
    else fs.rmSync(path.join(kept, `${name}.circuit.json`), { force: true })
    keepRoutes(own)
  }
  // (what it made is some megabytes: it is not left lying there until the next)
  fs.rmSync(path.join(work, "dist"), { recursive: true, force: true })
  return { ...outcome, took: Date.now() - began }
}

// The ones to try, but for any that has been already, just as it is.
const beside = besideHash()
const before = new Map(
  past.rounds.flatMap((one) => one.tries).map((one) => [one.id, one])
)
const toTry = []
for (const at of others.length > 0 ? others : [given]) {
  const source = fs.readFileSync(at, "utf8")
  const id = createHash("sha1").update(beside).update(source).digest("hex")
  const label = path.basename(at)
  const was = before.get(id)
  if (was) console.log(`${label}: tried already, as ${was.label}: ${was.said}`)
  else if (!toTry.some((one) => one.id === id)) toTry.push({ id, label, source })
}
const room = TRIES - round.tries.length
const over = toTry.splice(room)
if (over.length > 0)
  console.log(
    `Not tried, as there is room for only ${room} more: ${over.map((one) => one.label).join(", ")}.`
  )

const atOnce = Math.min(toTry.length, os.totalmem() >= ROOM_FOR_TWO ? 2 : 1)
const beganAll = Date.now()
const tookBefore = round.took
let good = [...before.values()].some((one) => one.routed)
const inTurn = async (slot) => {
  for (let one = toTry.shift(); one; one = toTry.shift()) {
    round.took = tookBefore + (Date.now() - beganAll)
    const minutes = Math.min(each, minutesLeft())
    if (minutes <= 0) {
      console.log(`${one.label}: not tried, as the time for it has gone.`)
      continue
    }
    const { counts, rank, said, took } = await tried(slot, one, minutes)
    const routed = rank?.[0] === 2
    good ||= routed
    if (counts)
      round.tries.push({ id: one.id, label: one.label, said, routed })
    round.took = tookBefore + (Date.now() - beganAll)
    remember()
    console.log(`${one.label} (${Math.max(1, Math.round(took / 1000))} s): ${said}`)
  }
}
await Promise.all(Array.from({ length: atOnce }, (_, i) => inTurn(i + 1)))
remember()

if (good)
  console.log(
    `\nIt routes: ${path.join(kept, `${name}${ENDING}`)}\nMake that the board's file, and build it.${routesSaid()}`
  )
else if (round.tries.length >= TRIES || minutesLeft() < 1)
  console.log(`\n${spent()}`)
else
  console.log(
    `\n${bestSaid()}${TRIES - round.tries.length} tries and ${Math.floor(minutesLeft())} minutes are left before the board has to change. Look at where it stopped, and give that place more room, before the next.`
  )
process.exitCode = good ? 0 : 1
