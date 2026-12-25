// Runs tscircuit for Enclose's kit (https://enclose.dev): for board.mjs, which builds a
// board, board-try.mjs, which tries out how one routes, and board-cost.mjs, which says
// what one costs to have made, beside this.
//
// This file belongs to Enclose, and is of no use by itself: do not copy it into a project.
//
// tscircuit is fetched by npx the first time, and kept by it from then on. It is made to
// run under Bun, and is run so where there is one; where there is none it is run under
// Node.js, with tsx for it to read a board's TypeScript by.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

import { NOTING_POURS } from "./board-planes.mjs"

/** The tscircuit boards are built with: the one the app is known to work with. */
export const TSCIRCUIT = "tscircuit@0.0.3389"

/** What has Node.js read a board's TypeScript, where there is no Bun to run tscircuit. */
const TSX = "tsx@4.20.6"

/**
 * What tscircuit is run with. All of it comes from npm's registry, none from git, so
 * npm 12, which fetches nothing from git unless it is let, needs letting in nothing. Its
 * install scripts are left to run: sharp, which a build reaches, gets its binary so.
 * And tscircuit counts how its command line is used unless it is told not to: it is
 * told, as the privacy policy says.
 */
const TSCI_ENV = { ...process.env, TSCI_TELEMETRY_DISABLED: "1" }

/** What is being run of tscircuit's now. */
const running = new Set()

/** End all that is being run of tscircuit's, for it not to be left to go on alone. */
export function endRunning() {
  // (at once: the router is busy, and hears nothing gentler until it is done)
  for (const child of running) child.kill("SIGKILL")
}

/** tscircuit's own folder, by the file in it that is imported. */
function tscircuitAt(entry) {
  const inside = `${path.sep}node_modules${path.sep}tscircuit`
  return entry.slice(0, entry.lastIndexOf(inside + path.sep) + inside.length)
}

/** tscircuit as it is run in a folder, `work`, which a board has been put in. */
export function tscircuitIn(work) {
  /** What has been asked of npx, kept in the work folder for the builds after. */
  const KEPT = path.join(work, ".tscircuit.json")
  function kept() {
    try {
      const was = JSON.parse(fs.readFileSync(KEPT, "utf8"))
      return was.version === TSCIRCUIT ? was : {}
    } catch {
      // nothing asked yet
      return {}
    }
  }
  const keepAsked = (more) =>
    fs.writeFileSync(
      KEPT,
      JSON.stringify({ ...kept(), version: TSCIRCUIT, ...more })
    )

  /**
   * Where npx keeps a package, `spec`, fetched first where it is not there: its folder,
   * or null where it cannot be had.
   */
  function fetchedPackage(spec) {
    // npx puts the folder of what it runs first on the PATH: the package is beside it
    const find = `const p = require("path"), f = require("fs")
for (const bin of (process.env.PATH ?? "").split(p.delimiter)) {
  const at = p.join(bin, "..", ${JSON.stringify(spec.slice(0, spec.lastIndexOf("@")))})
  if (f.existsSync(p.join(at, "package.json"))) { process.stdout.write(at); break }
}`
    try {
      const at = execFileSync("npx", ["--yes", "-p", spec, "node", "-e", find], {
        cwd: work,
        env: TSCI_ENV,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        shell: process.platform === "win32",
      }).trim()
      return at && fs.existsSync(at) ? at : null
    } catch {
      return null
    }
  }

  /**
   * Where the tscircuit that npx keeps for TSCIRCUIT is, as a file to import: asked of
   * npx once, and kept in the work folder for the builds after. Null where it cannot be
   * found.
   */
  function realTscircuit() {
    const { entry: had } = kept()
    if (had && fs.existsSync(had)) return had
    const at = fetchedPackage(TSCIRCUIT)
    if (!at) return null
    const pkg = JSON.parse(
      fs.readFileSync(path.join(at, "package.json"), "utf8")
    )
    const dot = pkg.exports?.["."]
    const named =
      (typeof dot === "string" ? dot : (dot?.import ?? dot?.default)) ??
      pkg.module ??
      pkg.main
    const entry = named && path.join(at, named)
    if (!entry || !fs.existsSync(entry)) return null
    keepAsked({ entry })
    return entry
  }

  /** The folder of packages the tscircuit that npx keeps is in, or null. */
  function modulesOfTscircuit() {
    const entry = realTscircuit()
    if (!entry) return null
    const parts = entry.split(path.sep)
    const at = parts.lastIndexOf("node_modules")
    return at < 0 ? null : parts.slice(0, at + 1).join(path.sep)
  }

  /**
   * What tscircuit's command line is run by, with what to give it before anything else:
   * Bun, which it is made for, or Node.js with tsx. Node.js alone cannot read a board's
   * .tsx file. Null where neither can be had. Worked out once.
   */
  let runs
  function runner() {
    if (runs !== undefined) return runs
    runs = null
    const entry = realTscircuit()
    const cli = entry && path.join(tscircuitAt(entry), "cli.mjs")
    if (!cli || !fs.existsSync(cli)) return runs
    // (what asks may itself be run by Bun)
    const bun = process.versions.bun
      ? process.execPath
      : spawnSync("bun", ["--version"], { stdio: "ignore" }).status === 0
        ? "bun"
        : null
    if (bun) return (runs = [bun, cli])
    let { tsx } = kept()
    if (!tsx || !fs.existsSync(tsx)) {
      const at = fetchedPackage(TSX)
      tsx = at && path.join(at, "dist", "loader.mjs")
      if (!tsx || !fs.existsSync(tsx)) return runs
      keepAsked({ tsx })
    }
    return (runs = [process.execPath, "--import", pathToFileURL(tsx).href, cli])
  }

  /**
   * Run tscircuit's command line in the work folder: what it prints goes on to whoever
   * ran this, line by line, and to `each`, with which of its outputs it came on ("out" or
   * "err"); or only to `each`, `quiet`. `started` is given the process. Where `outTo`
   * names a file, what it prints on its output goes there instead, whole: it can end
   * before a long output has gone through a pipe. Resolves to how it ended.
   */
  function tsci(
    args,
    each = () => {},
    quiet = false,
    started = () => {},
    outTo = null
  ) {
    return new Promise((resolve) => {
      const by = runner()
      // (where it cannot be found, npx is left to say why)
      const [command, ...before] = by ?? ["npx", "--yes", "-p", TSCIRCUIT, "tsci"]
      const out = outTo === null ? "pipe" : fs.openSync(outTo, "w")
      const child = spawn(command, [...before, ...args], {
        cwd: work,
        stdio: ["ignore", out, "pipe"],
        env: TSCI_ENV,
        shell: !by && process.platform === "win32",
      })
      // (the child has the file of its own now)
      if (out !== "pipe") fs.closeSync(out)
      running.add(child)
      started(child)
      for (const [stream, to, on] of [
        [child.stdout, process.stdout, "out"],
        [child.stderr, process.stderr, "err"],
      ]) {
        if (!stream) continue
        let left = ""
        stream.on("data", (chunk) => {
          if (!quiet) to.write(chunk)
          const lines = (left + chunk).split("\n")
          left = lines.pop() ?? ""
          for (const line of lines) each(line.replace(/\x1b\[[0-9;]*m/g, ""), on)
        })
        // (and the last line, where it ends with none)
        stream.on("end", () => {
          if (left) each(left.replace(/\x1b\[[0-9;]*m/g, ""), on)
          left = ""
        })
      }
      child.on("error", (error) => {
        running.delete(child)
        resolve({ status: null, error })
      })
      child.on("close", (status) => {
        running.delete(child)
        resolve({ status, error: null })
      })
    })
  }

  /**
   * Give the work folder a tscircuit of its own, for its command line to make the board
   * with in place of its own: `written` is what that is, given the real one to import (a
   * file URL). Where the real one cannot be found there is none, and the board builds as
   * it would.
   */
  function giveOwnTscircuit(written) {
    const real = realTscircuit()
    if (!real) return
    // (with a node_modules of its own, the folder is looked in for all that the board
    // imports, React with it, and no longer has it fetched: so it has the rest of what
    // npx keeps beside tscircuit, as links)
    const beside = modulesOfTscircuit()
    const modules = path.join(work, "node_modules")
    fs.mkdirSync(modules, { recursive: true })
    for (const entry of fs.readdirSync(beside))
      if (entry !== "tscircuit" && !entry.startsWith("."))
        fs.symlinkSync(
          path.join(beside, entry),
          path.join(modules, entry),
          "junction"
        )
    const own = path.join(modules, "tscircuit")
    fs.mkdirSync(own, { recursive: true })
    fs.writeFileSync(
      path.join(own, "package.json"),
      JSON.stringify({ name: "tscircuit", type: "module", main: "index.mjs" })
    )
    fs.writeFileSync(
      path.join(own, "index.mjs"),
      written(pathToFileURL(real).href)
    )
  }

  return { tsci, giveOwnTscircuit, modulesOfTscircuit }
}

/**
 * A tscircuit for a work folder of its own: the real one at `real` (a file URL), but for a
 * RootCircuit that leaves the schematic out, whatever the board says.
 */
export function withoutSchematic(real) {
  return `// Written by Enclose's kit for this folder alone: tscircuit itself, but for a
// RootCircuit that leaves the schematic out.
import { RootCircuit as Root } from ${JSON.stringify(real)}
export * from ${JSON.stringify(real)}

export class RootCircuit extends Root {
  constructor(...args) {
    super(...args)
    this.schematicDisabled = true
  }
${NOTING_POURS}}
`
}
