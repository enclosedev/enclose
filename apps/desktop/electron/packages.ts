// A group's package: the one folder its projects are kept in, where projects go, called
// as the group is (Sound speaker.enclose). A Mac shows it as one file, an Enclose
// Project, and opens it with the app; Linux shows it as a folder. It is what is sent to
// somebody, as it is: inside, it is what an Enclose file unpacks to (enclose-file.ts),
// enclose-file.json saying what group it is and what projects are in it, then a folder
// for each project:
//
//   Sound speaker.enclose/
//     enclose-file.json                     { format, group, projects: [{ id, name, folder }] }
//     2026-10-05-2336-sound-speaker/        the speaker's folder, as it was before
//     2026-10-07-0912-push-to-talk-mic/     the mic's
//
// What is in each project's folder is the project's as before: its history, its built
// model, all of it. The app keeps the index up to date as the group changes, and moves
// the folders as the group is renamed or a project put in another one (projects.ts).
import fs from "node:fs"
import path from "node:path"

import {
  ENCLOSE_ENDING,
  INDEX_FILE,
  INDEX_FORMAT,
  type EncloseIndex,
} from "../shared/enclose-file-format"
import { LEFT_BEHIND } from "./archive"
import { writeWhole } from "./atomic"

/** The most letters a package's name has, before its ending: as many as a group's name. */
const NAME_LENGTH = 80

/**
 * What a group's package is called, before it is numbered: the group's name as it is
 * said, less what a file's name cannot have (a slash; a colon, which a Mac shows as one).
 */
export function packageName(name: string): string {
  const said = name
    // eslint-disable-next-line no-control-regex
    .replace(/[/\\:\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    // (a name starting with a dot is a hidden file's)
    .replace(/^\.+\s*/, "")
    .slice(0, NAME_LENGTH)
    .trim()
  return (said || "Untitled") + ENCLOSE_ENDING
}

/** Whether a folder is called as a package is (Sound speaker.enclose). */
export const calledAsPackage = (dir: string) =>
  path.basename(dir).toLowerCase().endsWith(ENCLOSE_ENDING)

/** The package a project's folder is in, where it is in one: null otherwise. */
export function packageOf(dir: string): string | null {
  const parent = path.dirname(dir)
  return parent !== dir && calledAsPackage(parent) ? parent : null
}

/**
 * Where a group's package goes in `parent`, called after the group, and numbered where
 * that is taken by anything else (Sound speaker 2.enclose). `mine` is a package of the
 * group's already, which is not in the way of itself.
 */
export function placeFor(parent: string, name: string, mine?: string): string {
  const called = packageName(name)
  const base = called.slice(0, -ENCLOSE_ENDING.length)
  for (let n = 1; ; n++) {
    const at = path.join(
      parent,
      n === 1 ? called : `${base} ${n}${ENCLOSE_ENDING}`
    )
    if (at === mine || !taken(at)) return at
  }
}

/** Whether there is anything at a path, whatever case the disk goes by. */
function taken(at: string): boolean {
  if (fs.existsSync(at)) return true
  // (a Mac's disk takes "Speaker.enclose" for "speaker.enclose": so is it said here)
  try {
    const lower = path.basename(at).toLowerCase()
    return fs
      .readdirSync(path.dirname(at))
      .some((name) => name.toLowerCase() === lower)
  } catch {
    return false
  }
}

/** Make a group's package in `parent`, called after it. Returns where it is. */
export function makePackage(parent: string, name: string): string {
  const at = placeFor(parent, name)
  fs.mkdirSync(at, { recursive: true })
  return at
}

/**
 * Write what a package says it holds, where that is not what it says already. Whether it
 * was written. (Where it cannot be, the package is a folder of projects all the same.)
 */
export function writeIndex(
  home: string,
  index: Omit<EncloseIndex, "format">
): boolean {
  const file = path.join(home, INDEX_FILE)
  const said =
    JSON.stringify({ format: INDEX_FORMAT, ...index }, null, 2) + "\n"
  try {
    if (fs.readFileSync(file, "utf8") === said) return false
  } catch {
    // not written yet
  }
  try {
    writeWhole(file, said)
    return true
  } catch {
    return false
  }
}

/**
 * Take a package away where nothing is left in it but what the app wrote there itself
 * (its index) and the note the Finder leaves in any folder it has shown. Whether it was.
 */
export function clearIfEmpty(home: string): boolean {
  try {
    const inside = fs.readdirSync(home)
    if (inside.some((name) => name !== INDEX_FILE && name !== ".DS_Store"))
      return false
    for (const name of inside) fs.unlinkSync(path.join(home, name))
    fs.rmdirSync(home)
    return true
  } catch {
    return false
  }
}

/** A folder by this name in `into`, numbered where the name is taken: not made yet. */
function freeIn(into: string, name: string): string {
  for (let n = 1; ; n++) {
    const at = path.join(into, n === 1 ? name : `${name}-${n}`)
    if (!taken(at)) return at
  }
}

/**
 * Move a project's folder into a package, keeping what it is called (numbered, where that
 * is taken there). Returns where it is now. It throws where it cannot be moved: across
 * disks, say.
 */
export function moveInto(dir: string, home: string): string {
  const to = freeIn(home, path.basename(dir))
  fs.renameSync(dir, to)
  return to
}

/**
 * What of a folder is not copied in with it, by name, wherever it is: the Pythons made
 * in it, which work only where they were made, and what is made again as it is wanted.
 */
const NOT_COPIED = new Set([...LEFT_BEHIND, ".venv", "venv"])

/** How a folder is copied in: its Pythons left, a link copied as the link it is. */
const COPYING = {
  recursive: true,
  // where the disk can, a copy that shares the original's blocks: no wait, no room taken
  mode: fs.constants.COPYFILE_FICLONE,
  verbatimSymlinks: true,
  filter: (from: string) => !NOT_COPIED.has(path.basename(from)),
}

/** The same as `copyInto`, at once: for a folder the user has just opened. */
export function copyIntoNow(dir: string, home: string): string {
  const to = freeIn(home, path.basename(dir))
  try {
    fs.cpSync(dir, to, COPYING)
  } catch (error) {
    fs.rmSync(to, { recursive: true, force: true })
    throw error
  }
  return to
}

/**
 * Copy a project's folder into a package, keeping what it is called (numbered, where
 * that is taken there): the folder itself is left as it is. Its history goes with it.
 * Where the disk can, the copy shares the original's blocks: no wait, and no room taken.
 * Returns where the copy is. Where it cannot be made whole, none of it is left.
 */
export async function copyInto(dir: string, home: string): Promise<string> {
  const to = freeIn(home, path.basename(dir))
  try {
    await fs.promises.cp(dir, to, COPYING)
  } catch (error) {
    fs.rmSync(to, { recursive: true, force: true })
    throw error
  }
  return to
}
