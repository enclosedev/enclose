// The project map, as the app's own process has it (see shared/map-format.ts): read from
// the folders of a project's group, each as the version it holds just now; and how one
// project connects to another, written in its own folder.
import fs from "node:fs"
import path from "node:path"

import { NEW_GROUP, type Project } from "../shared/api"
import { draftOf, FIRMWARE_FOLDER } from "../shared/firmware-format"
import {
  boardIdOf,
  LINKS_FILE,
  linkProblem,
  readLinks,
  relinked,
  type MapProject,
  type ProjectLink,
  type ProjectMap,
} from "../shared/map-format"
import { writeWhole } from "./atomic"
import { partOfChip } from "../shared/devices-format"
import { benchIn, benchTouched } from "./bench"
import { boardsIn, partsBuilt } from "./boards"
import { firmwareIn } from "./firmware"

/** The most of a small file of the app's in a folder that is read: none is near it. */
const MOST_BYTES = 512 * 1024

function readJson(file: string): unknown {
  try {
    if (fs.statSync(file).size > MOST_BYTES) return null
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return null
  }
}

/** What a project's model is called, as its manifest has it: null where it has none. */
function modelOf(project: Project): string | null {
  if (!project.manifest) return null
  const read = readJson(path.join(project.path, project.manifest))
  const title =
    typeof read === "object" && read !== null && "title" in read
      ? read.title
      : null
  return typeof title === "string" && title.trim() ? title.trim() : project.name
}

/**
 * The version a project's folder holds, as short as a tag has room for ("V6", for Version
 * 6, whatever it has been named): null where the project has had no conversation yet, or
 * versions are off (`holds` undefined).
 */
function versionOf(
  project: Project,
  holds: string | null | undefined
): string | null {
  if (holds === undefined || project.conversations.length === 0) return null
  const open =
    project.conversations.find((one) => one.id === holds) ??
    project.conversations.find((one) => one.main)
  return open ? `V${open.version}` : null
}

/** One project of the map, read from its folder. */
function mapped(
  project: Project,
  here: boolean,
  others: Project[],
  holds: string | null | undefined,
  elsewhere: readonly string[],
  ignored: string[]
): MapProject {
  const boards = boardsIn(project.path)
  const firmware = firmwareIn(project.path, elsewhere).map((one) => {
    const flashed = one.flashed
    const draft = one.now ? draftOf(one.now) : null
    const board = boardIdOf(one.board?.file)
    return {
      name: one.name,
      bench: benchIn(path.join(project.path, FIRMWARE_FOLDER, one.name)),
      version: one.version,
      released: one.releases.length > 0,
      now: one.now,
      releases: one.releases.map((release) => release.version).reverse(),
      built: Object.fromEntries(
        one.releases
          .filter((release) => release.sourceHash)
          .map((release) => [release.sourceHash.slice(0, 8), release.version])
      ),
      board,
      chip: one.board?.chip ?? null,
      part: partOfChip(
        board ? partsBuilt(project.path, board) : {},
        one.board?.chip ?? null
      ),
      builtFor: one.build?.revision ?? null,
      build: one.build && { ok: one.build.ok, version: one.build.version },
      flashed: flashed && { version: flashed.version, at: flashed.at },
      flashedRelease:
        one.flashes.findLast((flash) => draftOf(flash.version) === null) ??
        null,
      flashedDraft:
        (draft !== null &&
          one.flashes.findLast((flash) => draftOf(flash.version) === draft)) ||
        null,
      touched: one.touched,
      benchTouched: benchTouched(
        path.join(project.path, FIRMWARE_FOLDER, one.name)
      ),
      boards: one.flashes.map(({ usb, port, at, version }) => ({
        usb,
        port,
        at,
        version,
      })),
      undecided: one.flags.filter((flag) => flag.decision === null).length,
      trouble: one.trouble,
    }
  })
  // a link to a project of the group, by its id where the app wrote it, else by its name;
  // or between two of its own boards
  const links = readLinks(
    readJson(path.join(project.path, LINKS_FILE))
  ).flatMap((link) => {
    const to =
      link.project === null
        ? project
        : (others.find((other) => other.id === link.id) ??
          others.find((other) => other.name === link.project))
    return to
      ? [
          {
            to: to.id,
            via: link.via,
            why: link.why,
            here: link.here,
            there: link.there,
          },
        ]
      : []
  })
  return {
    id: project.id,
    name: project.name,
    version: versionOf(project, holds),
    here,
    model: modelOf(project),
    boards,
    firmware,
    links,
    ignored,
  }
}

/**
 * The map of a project's group: it and the other projects listed with it whose folders
 * are there, each as the version its folder holds (`holds`, by project: null where it
 * is none's yet, its main version's then, and no function at all where versions are
 * off). What was written to a board is read from a project's folder as its other
 * conversations left it too (`copies`, by project: see `firmwareIn`); and the boards
 * plugged in that are none of a project's (`ignored`, by project: see electron/ignored.ts).
 * Null where the project is not there to be mapped.
 */
export function mapOf(
  id: string,
  projects: Project[],
  holds: ((id: string) => string | null) | null,
  copies: (id: string) => string[] = () => [],
  ignored: (id: string) => string[] = () => []
): ProjectMap | null {
  const project = projects.find((one) => one.id === id)
  if (!project || project.missing) return null
  const group = projects.filter(
    (one) => one.group.id === project.group.id && !one.missing
  )
  return {
    group: group.length > 1 ? (project.group.name ?? NEW_GROUP) : null,
    projects: group.map((one) =>
      mapped(
        one,
        one.id === id,
        group.filter((other) => other !== one),
        holds ? holds(one.id) : undefined,
        copies(one.id),
        ignored(one.id)
      )
    ),
  }
}

/**
 * Write down in a project's folder how it connects to another of its group, in place of
 * what it said of the same two things before; or take that back. Says what was done, or
 * throws why not, in words an agent can put it right by.
 */
export function relink(
  root: string,
  link: ProjectLink,
  how: "put" | "taken"
): string {
  if (how === "put") {
    const problem = linkProblem(link.why)
    if (problem) throw new Error(problem)
  }
  const file = path.join(root, LINKS_FILE)
  const written = readJson(file)
  const had = readLinks(written).length
  const next = relinked(written, link, how)
  const between =
    link.project === null
      ? `the boards ${link.here} and ${link.there}`
      : `this project and "${link.project}"`
  if (how === "taken" && next.links.length === had)
    return `Nothing here said how ${between} connect.`
  writeWhole(file, `${JSON.stringify(next, null, 2)}\n`)
  return how === "put"
    ? `Written: the map shows a line between ${between}, with ${link.via ? `the ${link.via} symbol` : "no symbol"} on it, saying "${link.why.trim().replace(/\s+/g, " ")}".`
    : `Taken off the map.`
}
