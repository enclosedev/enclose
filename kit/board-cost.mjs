// Says what a circuit board costs to have made at JLCPCB, for Enclose
// (https://enclose.dev): as it was last built.
//
// This file belongs to Enclose: run it from where the app keeps it, and do not copy it
// into a project.
//
//     node /path/to/kit/board-cost.mjs pcb/main.circuit.tsx [--quantity 5]
//
// It is tscircuit's own estimate (`tsci quote estimate`), of so many boards made and all
// of them assembled: the board, its assembly, its parts, and shipping them to the United
// States with the duties paid, which is the only place it reckons the shipping and taxes
// for. Its prices are those tscircuit was last given, and how many of each part JLCPCB
// has is asked as it goes.
//
// It writes the estimate beside what was built of the board, as pcb/build/<name>.cost.json,
// where the app shows it; and says it in short. Nothing else in the project is changed.
// It ends with 0 where it said what the board costs, and 1 where it could not.
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { endRunning, tscircuitIn, TSCIRCUIT } from "./board-run.mjs"

/** What a board's file is called: its name, as the app knows the board by it, and this. */
const ENDING = ".circuit.tsx"
/** How many boards are reckoned for where it is not said, the fewest JLCPCB makes. */
const QUANTITY = 5
/** The most that are reckoned for. */
const MOST = 100_000
/** The layers of copper tscircuit has JLCPCB's prices for (TSCIRCUIT's: see board-run.mjs). */
const PRICED_LAYERS = [1, 2, 4, 6, 8]
/**
 * Those it has the price of a lead-free finish for, which JLCPCB gives a board by
 * default: the others are reckoned with a leaded one, which tscircuit adds nothing for.
 */
const FINISHED_LAYERS = [1, 2, 4]

const stop = (why) => {
  console.error(why)
  process.exit(1)
}

const args = process.argv.slice(2)
let quantity = QUANTITY
const given = []
for (let at = 0; at < args.length; at += 1) {
  if (args[at] === "--quantity") {
    quantity = Number(args[(at += 1)])
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MOST)
      stop(`--quantity is how many boards, a whole number from 1 to ${MOST}.`)
  } else given.push(args[at])
}
if (given.length !== 1)
  stop("Say which board: node board-cost.mjs pcb/<name>.circuit.tsx [--quantity 5]")
const file = path.resolve(given[0])
const name = path.basename(file).endsWith(ENDING)
  ? path.basename(file).slice(0, -ENDING.length)
  : null
if (!name) stop(`A board's file is called <name>${ENDING}: ${path.basename(file)} is not.`)

const built = path.join(path.dirname(file), "build")
const circuit = path.join(built, `${name}.circuit.json`)
let of
let layers = null
try {
  of = Math.round(fs.statSync(circuit).mtimeMs)
} catch {
  stop(`${name} has not been built yet: build it first, with board.mjs.`)
}
try {
  const board = JSON.parse(fs.readFileSync(circuit, "utf8")).find(
    (element) => element?.type === "pcb_board"
  )
  layers = Number.isInteger(board?.num_layers) ? board.num_layers : 2
} catch {
  stop(`What was built of ${name} does not read: build it again, with board.mjs.`)
}
// (where it has none, tscircuit stops partway, and says so less plainly)
if (!PRICED_LAYERS.includes(layers))
  stop(
    `tscircuit can only estimate boards of ${PRICED_LAYERS.slice(0, -1).join(", ")} or ${PRICED_LAYERS.at(-1)} layers, and ${name} has ${layers}.`
  )

// In a folder of its own, out of the project, as a build is: tscircuit leaves its own
// things where it is run.
const work = path.join(
  os.tmpdir(),
  "enclose-boards",
  createHash("sha1").update(path.dirname(file)).digest("hex").slice(0, 12) +
    "-cost"
)
fs.mkdirSync(work, { recursive: true })
for (const entry of fs.readdirSync(work))
  if (!entry.startsWith("."))
    fs.rmSync(path.join(work, entry), { recursive: true, force: true })
fs.copyFileSync(circuit, path.join(work, `${name}.circuit.json`))

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => {
    endRunning()
    process.exit(1)
  })

const { tsci } = tscircuitIn(work)
const out = path.join(work, "estimate.json")
const err = []
const ran = await tsci(
  [
    "quote",
    "estimate",
    `${name}.circuit.json`,
    "--quantity",
    String(quantity),
    "--assembled",
    String(quantity),
    ...(FINISHED_LAYERS.includes(layers) ? [] : ["--finish", "hasl_leaded"]),
    "--json",
  ],
  (line) => err.push(line),
  true,
  undefined,
  out
)
let estimate = null
try {
  // (what it prints before the estimate itself, if anything, is not of it)
  const text = fs.readFileSync(out, "utf8")
  estimate = JSON.parse(text.slice(text.indexOf("{")))
} catch {
  // it said nothing that reads
}
if (ran.status !== 0 || !estimate?.summary) {
  // why, in its last line that is not npm's, nor which file it was given
  const said = err
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !line.startsWith("npm ") &&
        !line.startsWith("Using provided file")
    )
  const why = ran.error?.message ?? said.at(-1)
  stop(
    `tscircuit could not estimate what ${name} costs${why ? `: ${why.replace(/\.$/, "")}` : ""}.` +
      (said.length > 1 ? `\n${said.slice(-6).join("\n")}` : "")
  )
}

if (!FINISHED_LAYERS.includes(layers))
  estimate.warnings = [
    ...(Array.isArray(estimate.warnings) ? estimate.warnings : []),
    `tscircuit has no price for a lead-free finish on a ${layers}-layer board: the finish is left out`,
  ]

const target = path.join(built, `${name}.cost.json`)
fs.writeFileSync(
  `${target}.part`,
  JSON.stringify({ of, at: Date.now(), quantity, tscircuit: TSCIRCUIT, estimate })
)
fs.renameSync(`${target}.part`, target)

const money = (n) => `$${Number(n).toFixed(2)}`
const total = estimate.summary.grandTotal
console.log(
  `${name}: ${quantity} board${quantity === 1 ? "" : "s"}, all assembled, at JLCPCB, delivered to the United States with duties paid, as built: ` +
    `${money(total.total)}, ${money(total.perBoard)} a board (from ${money(total.lowTotal)} to ${money(total.highTotal)}). ` +
    `Prices of ${estimate.priceTableVersion}.`
)
for (const row of estimate.summary.rows)
  console.log(`  ${row.label}: ${money(row.total)}`)
for (const line of estimate.bom ?? []) {
  const stock = line.part?.stock
  const needed = (line.quantity ?? 0) * quantity
  if (typeof stock === "number" && stock < needed)
    console.log(
      `  Short: ${line.designators?.join(", ")} (${line.part.lcsc}): JLCPCB has ${stock}, ${needed} needed.`
    )
}
for (const warning of estimate.warnings ?? [])
  console.log(`  ${typeof warning === "string" ? warning : (warning?.message ?? "")}`)
