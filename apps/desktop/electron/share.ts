// Sharing a group of projects on Enclose Cloud, for the account signed in to: a page
// anybody with its link may open (cloud.enclose.dev/p/<id>), with the group to add to
// Enclose or download as an Enclose file, and its models to look at. Sharing it again
// publishes an update, under the same link. See apps/cloud/src/share.ts.
//
// What is shared is the group as its Enclose file has it (enclose-file.ts: every file of
// each project but its history, what can hold a secret and what an agent takes for its
// own), sent in parts no bigger than the server takes in one request; and, for the page
// to show, each model's manifest and the files it names, with the project's colours.
// Each goes the way a backup's files do (cloud.ts): once, under its SHA-256, asked about
// first, so that what the server has already is not sent again.
//
// And the other way: a share's link handed to the app (enclose://add/<id>, from the
// page's Add to Enclose) has its Enclose file downloaded, to be opened as any other is.
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream as WebStream } from "node:stream/web"

import { COLOURS_FILE } from "../shared/colours-format"
import type { Progress, Share, SharesState } from "../shared/api"
import { FILE_LIMIT } from "./cloud"
import { packGroup, type ToPack } from "./enclose-file"
import { resolveInside } from "./projects"

/** How many files are sent at once. */
const AT_ONCE = 3
/** How often the window is told how far along it is, at most, ms. */
const TOLD_EVERY_MS = 100
/** The most a share's Enclose file may come to, downloaded: what one may unpack to. */
const MOST = 4 * 1024 ** 3
/** What a share's address is. */
export const SHARE_ID = /^[a-z0-9]{12}$/

/** A project of a group to share: where it is, and its model's manifest (absolute). */
export type ToShare = ToPack & { manifest: string | null }

export type ShareDeps = {
  /** where the account is kept */
  server: string
  /** what signs in to it: null where the app is not signed in */
  token: () => string | null
  get: typeof fetch
  /** a group's name and its projects, in the order it lists them: null where it is none */
  group: (id: string) => { name: string | null; projects: ToShare[] } | null
  onChange: (state: SharesState) => void
  /** the account keeps less, or more, than it did */
  done: () => void
  record: (
    event: "group shared" | "share stopped",
    properties: Record<string, string | number | boolean>
  ) => void
  /** the time, ms: the tests' own */
  now?: () => number
}

/** A file sent for a share: what it is, and where to read it (a part of the Enclose file, from `start`). */
type ToSend = {
  hash: string
  size: number
  abs: string
  start: number
}

/** What the server said, refusing. */
type Refusal = { code?: string; message?: string; missing?: string[] }
class Refused extends Error {
  readonly status: number
  readonly body: Refusal
  constructor(status: number, body: Refusal) {
    super(body.message ?? `The server answered ${status}`)
    this.status = status
    this.body = body
  }
}
class Offline extends Error {}

/** A file's SHA-256, read as it goes: of `size` bytes from `start`, where said. */
function hashOf(abs: string, start = 0, size?: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const digest = createHash("sha256")
    fs.createReadStream(abs, {
      start,
      end: size === undefined ? undefined : start + size - 1,
    })
      .on("data", (chunk) => digest.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(digest.digest("hex")))
  })
}

/**
 * What the page shows of a project, within it: its model's manifest, the files the
 * manifest names (each part's mesh and edges) and the project's colours. What is not
 * there, or not within the project, or too big to send, is left out.
 */
export function viewFilesOf(dir: string, manifest: string | null): string[] {
  if (!manifest) return []
  const files = new Set<string>()
  const add = (abs: string | null) => {
    if (!abs) return
    const within = path.relative(dir, abs)
    if (!within || within.startsWith("..") || path.isAbsolute(within)) return
    try {
      const stat = fs.statSync(abs)
      if (!stat.isFile() || stat.size > FILE_LIMIT) return
    } catch {
      return
    }
    files.add(within.split(path.sep).join("/"))
  }
  let read: unknown
  try {
    read = JSON.parse(fs.readFileSync(manifest, "utf8"))
  } catch {
    return []
  }
  add(manifest)
  const parts = (read as { parts?: unknown } | null)?.parts
  const from = path.dirname(manifest)
  if (Array.isArray(parts))
    for (const part of parts as { file?: unknown; edges?: unknown }[])
      for (const named of [part?.file, part?.edges])
        if (typeof named === "string") add(resolveInside(from, named))
  add(path.join(dir, COLOURS_FILE))
  return [...files].sort()
}

export class Sharing {
  private readonly deps: ShareDeps
  private now: SharesState = { shares: {}, working: null, failed: null }
  private toldAt = 0

  constructor(deps: ShareDeps) {
    this.deps = deps
  }

  get state(): SharesState {
    return this.now
  }

  private set(next: Partial<SharesState>, often = false) {
    this.now = { ...this.now, ...next }
    const at = (this.deps.now ?? Date.now)()
    if (often && at - this.toldAt < TOLD_EVERY_MS) return
    this.toldAt = at
    this.deps.onChange(this.now)
  }

  /** Ask the server which groups the account shares: none, signed out. */
  async refresh(): Promise<void> {
    if (!this.deps.token()) return this.signedOut()
    try {
      const reply = (await this.ask("/v1/shares", { method: "GET" })) as {
        shares: {
          id: string
          url: string
          group: string
          at: number
          takenDown: boolean
        }[]
      }
      const shares: Record<string, Share> = {}
      for (const one of reply.shares)
        shares[one.group] = {
          id: one.id,
          url: one.url,
          at: one.at,
          takenDown: one.takenDown,
        }
      this.set({ shares })
    } catch {
      // (as it was: asked again next time)
    }
  }

  /** Signed out: nothing is shared from here, as far as the app can say. */
  signedOut() {
    if (Object.keys(this.now.shares).length || this.now.failed)
      this.set({ shares: {}, failed: null })
  }

  /** Share a group, or publish it again: done once it is, or has failed (as said). */
  async publish(group: string): Promise<void> {
    if (this.now.working || !this.deps.token()) return
    const clock = this.deps.now ?? Date.now
    const began = clock()
    const update = Boolean(this.now.shares[group])
    let bytes: Progress = { done: 0, total: 0 }
    this.set({
      working: { group, stage: "packing", bytes },
      failed: null,
    })
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "enclose-share-"))
    let projects = 0
    try {
      const found = this.deps.group(group)
      if (!found || !found.projects.length)
        throw new Error("That group has no projects.")
      projects = found.projects.length
      const name = found.name ?? found.projects[0].name
      const file = path.join(scratch, "share.enclose")
      const packed = await packGroup(found.name, found.projects, file)

      // the Enclose file, in parts the server takes
      const parts: ToSend[] = []
      for (let start = 0; start < packed.bytes; start += FILE_LIMIT) {
        const size = Math.min(FILE_LIMIT, packed.bytes - start)
        parts.push({
          hash: await hashOf(file, start, size),
          size,
          abs: file,
          start,
        })
      }
      // and what the page shows of each model
      const shown: {
        path: string
        hash: string
        size: number
        abs: string
      }[][] = []
      for (const project of found.projects) {
        const files = []
        for (const within of viewFilesOf(project.path, project.manifest)) {
          const abs = path.join(project.path, within)
          files.push({
            path: within,
            abs,
            size: fs.statSync(abs).size,
            hash: await hashOf(abs),
          })
        }
        shown.push(files)
      }

      const all = new Map<string, ToSend>()
      for (const part of parts) all.set(part.hash, part)
      for (const files of shown)
        for (const one of files) all.set(one.hash, { ...one, start: 0 })
      const body = JSON.stringify({
        group: { id: group, name },
        projects: found.projects.map((project, n) => ({
          id: project.id,
          name: project.name,
          model:
            project.manifest &&
            path
              .relative(project.path, project.manifest)
              .split(path.sep)
              .join("/"),
          files: shown[n].map(({ path, hash, size }) => ({ path, hash, size })),
        })),
        file: parts.map(({ hash, size }) => ({ hash, size })),
      })

      const send = async (hashes: string[]) => {
        const toSend = hashes.map((hash) => all.get(hash)!).filter(Boolean)
        bytes = {
          done: 0,
          total: toSend.reduce((sum, one) => sum + one.size, 0),
        }
        this.set({ working: { group, stage: "uploading", bytes } })
        const queue = [...toSend]
        const worker = async () => {
          for (let one = queue.shift(); one; one = queue.shift()) {
            await this.sendFile(one)
            bytes = { ...bytes, done: bytes.done + one.size }
            this.set({ working: { group, stage: "uploading", bytes } }, true)
          }
        }
        await Promise.all(
          Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker)
        )
      }
      await send(await this.missing([...all.keys()]))

      this.set({ working: { group, stage: "publishing", bytes } })
      const post = () =>
        this.ask("/v1/shares", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        }) as Promise<{ id: string; url: string }>
      let made: { id: string; url: string }
      try {
        made = await post()
      } catch (error) {
        // (gone from the server meanwhile, as a project's backup was taken off it)
        if (!(error instanceof Refused) || error.body.code !== "MISSING")
          throw error
        await send(error.body.missing ?? [])
        this.set({ working: { group, stage: "publishing", bytes } })
        made = await post()
      }
      this.set({
        shares: {
          ...this.now.shares,
          [group]: {
            id: made.id,
            url: made.url,
            at: clock(),
            takenDown: false,
          },
        },
        working: null,
      })
      this.deps.record("group shared", {
        outcome: "done",
        update,
        projects,
        megabytes: Math.round((packed.bytes / 1024 ** 2) * 10) / 10,
        seconds: Math.round((clock() - began) / 1000),
      })
    } catch (error) {
      console.error("[share]", error)
      if (error instanceof Refused && error.body.code === "TAKEN_DOWN") {
        const was = this.now.shares[group]
        if (was)
          this.set({
            shares: {
              ...this.now.shares,
              [group]: { ...was, takenDown: true },
            },
          })
      }
      this.set({ working: null, failed: { group, trouble: troubleOf(error) } })
      this.deps.record("group shared", {
        outcome: outcomeOf(error),
        update,
        projects,
        megabytes: 0,
        seconds: Math.round((clock() - began) / 1000),
      })
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true })
      this.deps.done()
    }
  }

  /** Stop sharing a group: its page says nothing is shared there. What went wrong, where something did. */
  async stop(group: string): Promise<string | null> {
    const share = this.now.shares[group]
    if (!share) return null
    try {
      await this.ask(`/v1/shares/${share.id}`, { method: "DELETE" })
    } catch (error) {
      // (gone already)
      if (!(error instanceof Refused && error.status === 404))
        return troubleOf(error)
    }
    const shares = { ...this.now.shares }
    delete shares[group]
    this.set({ shares, failed: null })
    this.deps.record("share stopped", { takenDown: share.takenDown })
    this.deps.done()
    return null
  }

  /** Forget what went wrong the last time. */
  dismiss() {
    if (this.now.failed) this.set({ failed: null })
  }

  /** Which of these files the server has not got. */
  private async missing(hashes: string[]): Promise<string[]> {
    const missing: string[] = []
    for (let at = 0; at < hashes.length; at += 1000) {
      const reply = (await this.ask("/v1/backup/missing", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hashes: hashes.slice(at, at + 1000) }),
      })) as { missing: string[] }
      missing.push(...reply.missing)
    }
    return missing
  }

  private async sendFile(one: ToSend) {
    const body = Buffer.alloc(one.size)
    const handle = await fs.promises.open(one.abs, "r")
    try {
      await handle.read(body, 0, one.size, one.start)
    } finally {
      await handle.close()
    }
    // (changed since it was hashed: what the share says is no longer it)
    if (createHash("sha256").update(body).digest("hex") !== one.hash)
      throw new Error("A file changed while it was being shared. Try again.")
    await this.ask(`/v1/backup/files/${one.hash}`, {
      method: "PUT",
      body: new Uint8Array(body.buffer, body.byteOffset, body.byteLength),
    })
  }

  /** A request to the server, signed in: Offline where it could not be reached. */
  private async ask(route: string, init: RequestInit): Promise<unknown> {
    const token = this.deps.token()
    if (!token) throw new Refused(401, {})
    let response: Response
    try {
      response = await this.deps.get(`${this.deps.server}${route}`, {
        ...init,
        headers: { authorization: `Bearer ${token}`, ...init.headers },
      })
    } catch {
      throw new Offline()
    }
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Refused(response.status, body as Refusal)
    return body
  }
}

function outcomeOf(error: unknown): string {
  if (error instanceof Offline) return "offline"
  if (error instanceof Refused && error.body.code === "FULL") return "full"
  if (error instanceof Refused && error.body.code === "TAKEN_DOWN")
    return "taken down"
  return "failed"
}

function troubleOf(error: unknown): string {
  if (error instanceof Offline)
    return "Couldn't reach Enclose Cloud. Check your connection and try again."
  if (error instanceof Refused) {
    if (error.status === 401) return "You were signed out. Sign in again."
    if (error.body.code === "FULL")
      return "Your account has no room for it. Take some projects off Enclose Cloud in Settings, Account, and try again."
    if (error.body.message) return error.body.message
  }
  if (
    error instanceof Error &&
    (error as NodeJS.ErrnoException).code === "ENOSPC"
  )
    return "There isn't room on this computer to pack it. Free some space and try again."
  if (error instanceof Error && error.message.startsWith("A file changed"))
    return error.message
  return "Couldn't share it. Try again."
}

/**
 * A share's Enclose file, downloaded from the server into a folder made for it: the file
 * (called as its group is), to be opened. Throws, saying why, where it can't be had.
 */
export async function downloadShare(
  server: string,
  id: string,
  get: typeof fetch
): Promise<{ file: string; scratch: string }> {
  let response: Response
  try {
    response = await get(`${server}/p/${id}/download`)
  } catch {
    throw new Error(
      "Couldn't reach Enclose Cloud. Check your connection and try again."
    )
  }
  if (response.status === 410)
    throw new Error("It was taken down, and is no longer shared.")
  if (response.status === 404)
    throw new Error("It's no longer shared, or its link is mistyped.")
  if (!response.ok || !response.body)
    throw new Error("Enclose Cloud couldn't give it. Try again in a moment.")
  const size = Number(response.headers.get("content-length"))
  if (Number.isFinite(size) && size > MOST)
    throw new Error("It's bigger than Enclose opens.")
  const called = /filename\*=UTF-8''([^;]+)/i.exec(
    response.headers.get("content-disposition") ?? ""
  )
  let name = `${id}.enclose`
  try {
    if (called) name = path.basename(decodeURIComponent(called[1]))
  } catch {
    // (as its address has it)
  }
  if (!name.endsWith(".enclose") || name.startsWith(".")) name = `${id}.enclose`
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "enclose-add-"))
  const file = path.join(scratch, name)
  try {
    await pipeline(
      Readable.fromWeb(response.body as WebStream),
      fs.createWriteStream(file)
    )
  } catch (error) {
    fs.rmSync(scratch, { recursive: true, force: true })
    throw new Error("The download stopped. Try again.", { cause: error })
  }
  return { file, scratch }
}
