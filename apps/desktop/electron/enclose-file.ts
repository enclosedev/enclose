// An Enclose file: the projects of a group in one file, to send to someone or keep
// (Sound speaker.enclose). Opened, it makes each of them a project again, in a group of
// its own, in the folder where new projects go: what was opened is left as it was.
//
// Inside, it is the archive an example is fetched as (archive.ts): a tar, squeezed with
// Brotli. First comes enclose-file.json, which says what group it is and what projects
// are in it, each with a folder of its own in the archive:
//
//   enclose-file.json        { format, group, projects: [{ id, name, folder }] }
//   sound-speaker/model.py   the speaker's files
//   push-to-talk-mic/...     the mic's
//
// What goes in is a project as it stands, its model built with it, so it opens with
// nothing to run: not its history (.git), the Pythons made in it, what PlatformIO or npm
// fetch and build, or what may hold a secret (.env). Nothing in it is run as it is
// opened, either: whoever made the file is not the user. What an agent takes for its
// own instructions or settings (CLAUDE.md, AGENTS.md, .claude/, .mcp.json and the like)
// is taken out wherever it is, so that nobody can tell the user's agent what to do by
// way of a file; and no build starts until the user trusts the projects' code (see
// `received` in projects.ts).
import fs from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import zlib from "node:zlib"

import {
  INDEX_FILE as INDEX,
  INDEX_FORMAT as FORMAT,
  type EncloseIndex,
} from "../shared/enclose-file-format"
import { LINKS_FILE } from "../shared/map-format"
import {
  END,
  LEFT_BEHIND,
  headerOf,
  paddingOf,
  pathsIn,
  unpack,
  type Filed,
} from "./archive"
import { boardsTogether } from "./examples"
import {
  dropOwnSettings,
  folderName,
  makeFolder,
  resolveInside,
  slugOf,
} from "./projects"

/** The most an Enclose file may come to, unpacked. */
const MOST = 4 * 1024 ** 3

export type { EncloseIndex }

/** A project to go in an Enclose file: what it is known and called by, and its folder. */
export type ToPack = { id: string; name: string; path: string }

/** What never goes in, by name, wherever it is in a project. */
const NEVER = new Set([
  ...LEFT_BEHIND,
  ".git",
  ".venv",
  "venv",
  "node_modules",
  // PlatformIO's own: its toolchains and libraries, and what it builds a firmware in
  ".pio",
])
/**
 * What the agents the app runs take for instructions or settings of a folder's own,
 * wherever in it they are (in lower case): what can tell the agent what to do, have it
 * run commands without asking, or load code into it (an opencode plugin). Claude Code's,
 * Codex's, Grok's and opencode's, and the skills folder several of them read.
 */
const AGENTS_OWN = new Set([
  ".claude",
  "claude.md",
  "claude.local.md",
  ".mcp.json",
  ".codex",
  "agents.md",
  "agents.override.md",
  ".agent",
  ".gemini",
  "gemini.md",
  ".grok",
  "grok.md",
  ".opencode",
  "opencode.json",
  "opencode.jsonc",
  ".agents",
])

/** Whether a file or folder is what an agent takes for instructions or settings. */
export const agentsOwn = (name: string) => AGENTS_OWN.has(name.toLowerCase())

/** Whether a file or folder of a project stays out of its Enclose file. */
export function leftOut(name: string): boolean {
  return (
    NEVER.has(name) ||
    name === ".env" ||
    name.startsWith(".env.") ||
    agentsOwn(name)
  )
}

/** The folders the projects go in, in the archive: each called as its project, and no two alike. */
function foldersFor(names: string[]): string[] {
  const taken = new Set<string>()
  return names.map((name) => {
    const base = slugOf(name)
    let folder = base
    for (let n = 2; taken.has(folder.toLowerCase()); n++)
      folder = `${base}-${n}`
    taken.add(folder.toLowerCase())
    return folder
  })
}

/**
 * Write the projects given, as one group, to an Enclose file at `to`. It is written
 * beside it first and put in its place once whole, so that a file that is there is a
 * whole one. Each file of the projects is read as it is come to, not all at once.
 * Returns how many files went in, and how big it came to.
 */
export async function packGroup(
  group: string | null,
  projects: ToPack[],
  to: string
): Promise<{ files: number; bytes: number }> {
  const folders = foldersFor(projects.map((project) => project.name))
  const index: EncloseIndex = {
    format: FORMAT,
    group,
    projects: projects.map((project, n) => ({
      id: project.id,
      name: project.name,
      folder: folders[n],
    })),
  }
  const each = projects.map((project, n) => ({
    dir: project.path,
    folder: folders[n],
    files: pathsIn(project.path, "", leftOut),
  }))
  async function* archive() {
    const said = Buffer.from(JSON.stringify(index, null, 2) + "\n")
    yield headerOf(INDEX, said.length)
    yield said
    yield paddingOf(said.length)
    for (const { dir, folder, files } of each)
      for (const file of files) {
        const data = await fs.promises.readFile(path.join(dir, file))
        yield headerOf(`${folder}/${file}`, data.length)
        yield data
        yield paddingOf(data.length)
      }
    yield END
  }
  const part = `${to}.part`
  try {
    await pipeline(
      Readable.from(archive()),
      zlib.createBrotliCompress({
        params: {
          // squeezed well enough in a second or two: the speaker and its mic come to
          // 50 MB of 274 (the best Brotli does is 49, in 13 seconds)
          [zlib.constants.BROTLI_PARAM_QUALITY]: 6,
          // far enough back to find a mesh that is in the folder twice
          [zlib.constants.BROTLI_PARAM_LGWIN]: 24,
        },
      }),
      fs.createWriteStream(part)
    )
    fs.renameSync(part, to)
  } catch (error) {
    fs.rmSync(part, { force: true })
    throw error
  }
  return {
    files: each.reduce((sum, one) => sum + one.files.length, 0),
    bytes: fs.statSync(to).size,
  }
}

/** What an Enclose file's index says, where it says it as one does: null otherwise. */
export function readIndex(written: unknown): EncloseIndex | null {
  if (typeof written !== "object" || written === null) return null
  const { format, group, projects } = written as Record<string, unknown>
  if (format !== FORMAT || !Array.isArray(projects) || projects.length === 0)
    return null
  const read: EncloseIndex["projects"] = []
  for (const one of projects as unknown[]) {
    const { id, name, folder } = (one ?? {}) as Record<string, unknown>
    if (
      typeof id !== "string" ||
      typeof name !== "string" ||
      !name.trim() ||
      typeof folder !== "string" ||
      !/^[^/\\]+$/.test(folder) ||
      folder === "." ||
      folder === ".." ||
      read.some((other) => other.folder === folder)
    )
      return null
    read.push({ id, name: name.trim(), folder })
  }
  return {
    format,
    group: typeof group === "string" && group.trim() ? group.trim() : null,
    projects: read,
  }
}

/** An Enclose file, read: what it says it is, and each project's files. */
export type Opened = {
  index: EncloseIndex
  files: Map<string, Filed[]>
}

/** Read an Enclose file. It throws, saying why, where it is not one. */
export async function readEncloseFile(file: string): Promise<Opened> {
  let unpacked: Filed[]
  try {
    unpacked = await unpack(await fs.promises.readFile(file), MOST)
  } catch (error) {
    throw new Error("It is not an Enclose file, or it is damaged.", {
      cause: error,
    })
  }
  const said = unpacked.find((one) => one.path === INDEX)
  let index: EncloseIndex | null
  try {
    index = said ? readIndex(JSON.parse(said.data.toString("utf8"))) : null
  } catch {
    index = null
  }
  if (!index)
    throw new Error(
      said
        ? "It was made by a newer Enclose: update the app to open it."
        : "It is not an Enclose file, or it is damaged."
    )
  const files = new Map<string, Filed[]>(
    index.projects.map((project) => [project.folder, []])
  )
  for (const one of unpacked) {
    const cut = one.path.indexOf("/")
    const of = cut > 0 ? files.get(one.path.slice(0, cut)) : undefined
    of?.push({ path: one.path.slice(cut + 1), data: one.data })
  }
  return { index, files }
}

/** A project written out of an Enclose file: where, what it is called, and what it was known by. */
export type Written = { dir: string; name: string; was: string }

/**
 * Write each project of an Enclose file to a folder of its own in `into`, named as a new
 * project's is. What an agent takes for instructions or settings is left out, wherever
 * it is (a file may be made by anything, not only by the app), and the boards are taken
 * to be as new as what was built of them: nothing is to run as the projects open. Where
 * one cannot be written, none is: the folders were made a moment ago, and are all copies.
 */
export function writeProjects(
  opened: Opened,
  into: string,
  now = new Date()
): Written[] {
  const written: Written[] = []
  try {
    for (const project of opened.index.projects) {
      const dir = makeFolder(into, folderName(project.name, now))
      written.push({ dir, name: project.name, was: project.id })
      for (const file of opened.files.get(project.folder) ?? []) {
        if (file.path.split("/").some(agentsOwn)) continue
        const to = resolveInside(dir, file.path)
        if (!to) throw new Error(`"${file.path}" is not a place in a project`)
        fs.mkdirSync(path.dirname(to), { recursive: true })
        fs.writeFileSync(to, file.data)
      }
      dropOwnSettings(dir)
      boardsTogether(dir)
    }
  } catch (error) {
    for (const { dir } of written)
      fs.rmSync(dir, { recursive: true, force: true })
    throw error
  }
  return written
}

/**
 * What a package says it holds (packages.ts), where it says so as an Enclose file does.
 * It throws, saying why, where it does not.
 */
export function readPackageIndex(dir: string): EncloseIndex {
  let said: string
  try {
    said = fs.readFileSync(path.join(dir, INDEX), "utf8")
  } catch {
    throw new Error("It is not an Enclose file, or it is damaged.")
  }
  let read: unknown = null
  try {
    read = JSON.parse(said)
  } catch {
    // not what one says
  }
  const index = readIndex(read)
  if (index) return index
  const format = (read as { format?: unknown } | null)?.format
  throw new Error(
    typeof format === "number" && format > FORMAT
      ? "It was made by a newer Enclose: update the app to open it."
      : "It is not an Enclose file, or it is damaged."
  )
}

/**
 * Copy each project of a package that came from elsewhere (somebody's, sent) to a folder
 * of its own in `into`, as `writeProjects` writes those of an Enclose file, and leaving
 * out what that leaves out: its history, its Pythons, what may hold a secret, and what
 * an agent takes for instructions or settings. Links are not followed, nor copied: a
 * link in somebody's package may point anywhere on this computer. Where one cannot be
 * copied, none is.
 */
export async function copyPackage(
  dir: string,
  into: string,
  now = new Date()
): Promise<Written[]> {
  const index = readPackageIndex(dir)
  const written: Written[] = []
  try {
    for (const project of index.projects) {
      const from = path.join(dir, project.folder)
      if (!fs.statSync(from).isDirectory())
        throw new Error(`"${project.folder}" is not a folder`)
      const to = makeFolder(into, folderName(project.name, now))
      written.push({ dir: to, name: project.name, was: project.id })
      await fs.promises.cp(from, to, {
        recursive: true,
        filter: async (source) => {
          if (source === from) return true
          if (leftOut(path.basename(source))) return false
          const stat = await fs.promises.lstat(source)
          return stat.isDirectory() || stat.isFile()
        },
      })
      dropOwnSettings(to)
      boardsTogether(to)
    }
  } catch (error) {
    for (const { dir: made } of written)
      fs.rmSync(made, { recursive: true, force: true })
    throw error
  }
  return written
}

/**
 * Each project's links to the others of its group, by the ids they go by now: the ids
 * they had are the ones of whoever made the file. A link to a project that is not here
 * keeps what it said; what else the file says is left as it was.
 */
export function relink(dirs: string[], ids: Map<string, string>) {
  for (const dir of dirs) {
    const file = path.join(dir, LINKS_FILE)
    let written: unknown
    try {
      written = JSON.parse(fs.readFileSync(file, "utf8"))
    } catch {
      continue
    }
    const links = (written as { links?: unknown } | null)?.links
    if (!Array.isArray(links)) continue
    let changed = false
    for (const link of links) {
      const id = (link as { id?: unknown } | null)?.id
      const now = typeof id === "string" ? ids.get(id) : undefined
      if (now && now !== id) {
        ;(link as { id: string }).id = now
        changed = true
      }
    }
    if (changed) fs.writeFileSync(file, JSON.stringify(written, null, 2) + "\n")
  }
}
