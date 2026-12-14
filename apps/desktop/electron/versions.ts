// A project as each of its conversations has it.
//
// A project has one folder, and every conversation about it is had there. So that each
// can go its own way with the model, the folder is kept as each conversation left it.
// When another is turned to, the folder is copied aside, whole, for the one that is
// left; and where the one turned to was left before, the folder is put as it was copied
// for that one then. (On a Mac's own disk a copy takes no room until one of the two is
// written to.) A conversation that has not been left yet has no copy: it begins from
// the folder as it stands, which is how a new one takes up where another had got to.
//
// So the folder is always one conversation's, the one that is `on`, and whatever is
// done in it, by a turn or by hand or by anything else, is done to that conversation's
// version of the project. What a folder holds that is not the project's own (see
// LEFT_OUT in changes.ts) is the same for them all, and is left alone.
//
// Where versions are not kept (it can be switched off in the settings), nothing is
// copied: the folder is the one version there is, and which conversation is on only
// follows the one that is shown. Copies made before that stay as they were made.
//
// A copy is not kept for ever: one left alone longer than the settings say is let go
// (see prune), and its conversation, turned to again, carries on from the folder as it
// then is. The main version's copy is kept, however old.
import fs from "node:fs"
import path from "node:path"

import { writeWhole } from "./atomic"
import { copy, eachOf, filesOf, hashOf } from "./changes"
import { Locks } from "./locks"

/**
 * Which conversation a project's folder is, which it was being put as, if it was, and
 * which was made the project's main version, if one was.
 */
type Index = {
  on: string | null
  /**
   * The conversation the folder is being put as: set for as long as that takes, so that
   * an app quit in the middle of it can see it through the next time.
   */
  turning: string | null
  /**
   * The conversation that was made the main version of the project. Null until one is:
   * the first to have begun is, then (see threads.ts).
   */
  main: string | null
  /**
   * The conversations whose copy was let go for having been left alone too long, not
   * turned to since: each is told so, the next time it is.
   */
  cleared: string[]
  /**
   * The conversations turned to since their copy was let go, whose agent has not been
   * told so yet: it is, with what is next said in it (see threads.ts).
   */
  untold: string[]
}

/**
 * A folder that became another conversation's: whose it was, whose it is, and whether
 * its files were put as they had been copied for that one (it had been left before).
 */
export type Turned = {
  from: string | null
  to: string
  restored: boolean
  /** the one turned to had its copy let go (see prune): it has the folder as it was */
  cleared?: boolean
}

/** How each file of a folder stood when it was copied aside, by where it is in the folder. */
type Stood = Record<string, { size: number; mtimeMs: number }>

/** Where the files of a copy are in it, and where it says how each stood when it was made. */
const FILES = "files"
const STOOD = "stood.json"
/**
 * What a copy has in it, where it was made of a folder with nothing of the project's in
 * it: only such a copy is put as a folder that has anything in it, which it empties.
 */
const EMPTY = "empty"

/** Why a folder could not be copied aside, or put as it was copied, in words to show. */
const reason = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

/** What a conversation goes by, where it is to name a folder: nothing that leads out of one. */
const named = (id: unknown): id is string =>
  typeof id === "string" && /^[\w-]+$/.test(id)

export class Versions {
  private readonly dir: string
  private indexes = new Map<string, Index>()
  /**
   * one thing at a time is done with a project's versions: and, where the lock is the
   * one everything else done in its folder holds (see locks.ts), with its folder
   */
  private readonly locks: Locks
  /** how much is under way, or waiting to be, by project */
  private under = new Map<string, number>()

  constructor(dir: string, locks = new Locks()) {
    this.dir = dir
    this.locks = locks
  }

  private root(projectId: string, conversationId?: string) {
    return conversationId
      ? path.join(this.dir, projectId, conversationId)
      : path.join(this.dir, projectId)
  }

  private index(projectId: string): Index {
    let index = this.indexes.get(projectId)
    if (index) return index
    index = { on: null, turning: null, main: null, cleared: [], untold: [] }
    try {
      const kept = JSON.parse(
        fs.readFileSync(path.join(this.root(projectId), "index.json"), "utf8")
      ) as Partial<Index> | null
      index = {
        on: named(kept?.on) ? kept.on : null,
        turning: named(kept?.turning) ? kept.turning : null,
        main: named(kept?.main) ? kept.main : null,
        cleared: Array.isArray(kept?.cleared) ? kept.cleared.filter(named) : [],
        untold: Array.isArray(kept?.untold) ? kept.untold.filter(named) : [],
      }
    } catch {
      // nothing kept, or nothing that reads as it
    }
    this.indexes.set(projectId, index)
    return index
  }

  private save(projectId: string) {
    try {
      fs.mkdirSync(this.root(projectId), { recursive: true })
      writeWhole(
        path.join(this.root(projectId), "index.json"),
        JSON.stringify(this.index(projectId))
      )
    } catch {
      // kept for as long as the app is up, then
    }
  }

  /** One after another: a folder is not copied aside while it is being put another way. */
  private queued<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    this.under.set(projectId, (this.under.get(projectId) ?? 0) + 1)
    const over = () => {
      const left = (this.under.get(projectId) ?? 1) - 1
      if (left > 0) this.under.set(projectId, left)
      else this.under.delete(projectId)
    }
    return this.locks.hold(projectId, work).finally(over)
  }

  /** The conversation a project's folder is as it has it. Null if it has been nobody's yet. */
  on(projectId: string): string | null {
    return this.index(projectId).on
  }

  /**
   * A project's folder as it was copied aside for each conversation that was left: where
   * the copies are, each the folder whole. For what is true of the thing itself whichever
   * conversation the folder is (what was written to a board on the desk, say), and so
   * is not to be lost sight of when another is turned to.
   */
  copies(projectId: string): string[] {
    let names: string[]
    try {
      names = fs.readdirSync(this.root(projectId))
    } catch {
      return []
    }
    return names
      .filter(named)
      .map((name) => path.join(this.root(projectId, name), FILES))
      .filter((files) => fs.existsSync(files))
  }

  /** Whether a project's folder is being copied aside or put another way just now. */
  busy(projectId: string): boolean {
    return this.under.has(projectId)
  }

  /**
   * Whether a folder can be copied aside, for a conversation to have it its own way:
   * there is not too much in it (see changes.ts).
   */
  async fits(folder: string): Promise<boolean> {
    return (await filesOf(folder).catch(() => null)) !== null
  }

  /** Whether a conversation has a copy of the folder: it was left, with versions kept. */
  private has(projectId: string, conversationId: string): boolean {
    return fs.existsSync(path.join(this.root(projectId, conversationId), FILES))
  }

  /**
   * Copy a folder aside as a conversation has it, in place of the copy it had. False if
   * there is too much in it to copy. Rejects, in words to show, where it could not be
   * read or copied: the copy it had stands.
   */
  private async keep(
    projectId: string,
    conversationId: string,
    folder: string
  ): Promise<boolean> {
    const kept = this.root(projectId, conversationId)
    // made beside the one it is to take the place of, which is there until it is whole
    const fresh = `${kept}.new`
    try {
      // (a folder that cannot be read is not taken for one with nothing in it)
      const standing = await filesOf(folder)
      if (!standing) return false
      await fs.promises.rm(fresh, { recursive: true, force: true })
      await fs.promises.mkdir(path.join(fresh, FILES), { recursive: true })
      const stood: Stood = {}
      await eachOf(standing, async (file) => {
        await copy(
          path.join(folder, file.path),
          path.join(fresh, FILES, file.path)
        )
        stood[file.path] = { size: file.size, mtimeMs: file.mtimeMs }
      })
      await fs.promises.writeFile(
        path.join(fresh, STOOD),
        JSON.stringify(stood)
      )
      if (standing.length === 0)
        await fs.promises.writeFile(path.join(fresh, EMPTY), "")
      await fs.promises.rm(kept, { recursive: true, force: true })
      await fs.promises.rename(fresh, kept)
      return true
    } catch (error) {
      await fs.promises
        .rm(fresh, { recursive: true, force: true })
        .catch(() => {})
      throw new Error(
        `The project's folder could not be copied aside for the conversation it was, so it was left as it is (${reason(error)}).`,
        { cause: error }
      )
    }
  }

  /**
   * Put a folder as it was copied for a conversation: what it has that the copy has not
   * goes, and each file of the copy that is not in it as it was copied is written.
   * `last` is a file to see to after all the others: the one whose being written is
   * taken for the rest being so. False where nothing was done: there is too much in one
   * or the other, or the copy has nothing in it and does not say it was made so (an
   * earlier version could make such a copy of a folder it could not read), which is
   * not put as a folder with anything in it. Rejects, in words to show, where it could
   * not be done, part of the way through it may be.
   */
  private async put(
    projectId: string,
    conversationId: string,
    folder: string,
    last: string | null
  ): Promise<boolean> {
    try {
      return await this.putting(projectId, conversationId, folder, last)
    } catch (error) {
      throw new Error(
        `The project's folder could not be put as this conversation left it (${reason(error)}). It is tried again the next time a conversation is opened.`,
        { cause: error }
      )
    }
  }

  private async putting(
    projectId: string,
    conversationId: string,
    folder: string,
    last: string | null
  ): Promise<boolean> {
    const kept = path.join(this.root(projectId, conversationId), FILES)
    const copied = await filesOf(kept)
    const standing = await filesOf(folder)
    if (!copied || !standing) return false
    if (
      copied.length === 0 &&
      standing.length > 0 &&
      !fs.existsSync(path.join(this.root(projectId, conversationId), EMPTY))
    )
      return false
    let stood: Stood = {}
    try {
      stood = JSON.parse(
        await fs.promises.readFile(
          path.join(this.root(projectId, conversationId), STOOD),
          "utf8"
        )
      ) as Stood
    } catch {
      // nothing says how they stood: each is read, then
    }
    const wanted = new Set(copied.map((file) => file.path))
    const gone = standing.filter((file) => !wanted.has(file.path))
    await eachOf(gone, (file) =>
      fs.promises.rm(path.join(folder, file.path), { force: true })
    )
    for (const file of gone) {
      for (
        let above = path.dirname(file.path);
        above !== "." && above !== "";
        above = path.dirname(above)
      ) {
        const emptied = await fs.promises
          .rmdir(path.join(folder, above))
          .then(() => true)
          .catch(() => false)
        if (!emptied) break
      }
    }
    const there = new Map(standing.map((file) => [file.path, file]))
    const restore = async (
      file: (typeof copied)[number],
      preserveTime: boolean
    ) => {
      const from = path.join(kept, file.path)
      const at = path.join(folder, file.path)
      const is = there.get(file.path)
      const was = stood[file.path]
      // as it stood when it was copied, to the instant: not written to since, whichever
      // conversations the folder has been in between
      if (is && was && is.size === was.size && is.mtimeMs === was.mtimeMs)
        return
      if (
        is &&
        is.size === file.size &&
        (await hashOf(at)) === (await hashOf(from))
      )
        return
      await copy(from, at)
      // Preserve the original mtime on restored files so switching back hits the mtime
      // fast path instead of re-hashing every file.
      if (preserveTime && was) {
        const sec = was.mtimeMs / 1000
        await fs.promises.utimes(at, sec, sec).catch(() => {})
      }
    }
    const rest = copied.filter((file) => file.path !== last)
    const tail = copied.filter((file) => file.path === last)
    await eachOf(rest, (file) => restore(file, true))
    for (const file of tail) await restore(file, false)
    return true
  }

  /**
   * Have a project's folder be a conversation's. With versions `kept`, it is copied
   * aside for the conversation it was, and put as it was copied for this one, if it
   * ever was. Without, it only becomes this one's, as it stands. Resolves to what came
   * of it, or to null if the folder was this conversation's already. Rejects, in words
   * to show, where the folder could not be copied aside or put as it was copied: it is
   * then still the conversation's it was, or, where it was left part of the way to this
   * one, it is put the rest of the way the next time any conversation is turned to.
   */
  turnTo(
    projectId: string,
    to: string,
    folder: string,
    how: { kept: boolean; last?: string | null } = { kept: true }
  ): Promise<Turned | null> {
    return this.queued(projectId, async (): Promise<Turned | null> => {
      if (!named(to)) return null
      const index = this.index(projectId)
      const last = how.last ?? null
      const from = index.on
      let restored = false
      // One the app was quit in the middle of is seen through first: the folder is part
      // one conversation's and part another's, and nothing is to be copied of that.
      if (index.turning !== null) {
        const half = index.turning
        if (this.has(projectId, half))
          await this.put(projectId, half, folder, last)
        index.on = half
        index.turning = null
        this.save(projectId)
        restored = true
      }
      let cleared = false
      if (index.on !== to) {
        // only a folder that was copied aside is put another way: nothing is lost by it
        // (one with too much in it to copy is this one's as it stands, as it would be
        // without versions)
        const copied =
          how.kept &&
          index.on !== null &&
          (await this.keep(projectId, index.on, folder))
        if (copied && this.has(projectId, to)) {
          index.turning = to
          this.save(projectId)
          // (what could not be put is in the copy still, and it is seen through the
          // next time: until then the folder is still the one's it was)
          restored = (await this.put(projectId, to, folder, last)) || restored
          index.turning = null
        }
        index.on = to
        // (without versions, every conversation has the one folder: nothing is lost)
        cleared = how.kept && index.cleared.includes(to)
        index.cleared = index.cleared.filter((one) => one !== to)
        if (cleared && !index.untold.includes(to)) index.untold.push(to)
        this.save(projectId)
      }
      return from === to && !restored
        ? null
        : { from, to, restored, ...(cleared ? { cleared } : {}) }
    })
  }

  /**
   * Put a file into the copy a conversation has of a project's folder, where the copy
   * has none by that name: the folder has it from when it is next that conversation's.
   * False if the conversation has no copy, or one with the file in it already.
   */
  adopt(
    projectId: string,
    conversationId: string,
    name: string,
    contents: string
  ): Promise<boolean> {
    return this.queued(projectId, async () => {
      if (!named(projectId) || !named(conversationId)) return false
      if (!this.has(projectId, conversationId)) return false
      const at = path.join(this.root(projectId, conversationId), FILES, name)
      if (fs.existsSync(at)) return false
      await fs.promises.writeFile(at, contents)
      return true
    })
  }

  /** The conversation that was made the main version of a project: null if none was. */
  main(projectId: string): string | null {
    return this.index(projectId).main
  }

  /** Make a conversation the main version of a project. */
  setMain(projectId: string, conversationId: string) {
    if (!named(conversationId)) return
    this.index(projectId).main = conversationId
    this.save(projectId)
  }

  /**
   * A conversation is discarded: the copy it had of the folder goes with it. False where
   * the folder is that conversation's: it is to be turned to another first.
   */
  discard(projectId: string, conversationId: string): Promise<boolean> {
    return this.queued(projectId, async () => {
      if (!named(projectId) || !named(conversationId)) return false
      const index = this.index(projectId)
      if (index.on === conversationId || index.turning === conversationId)
        return false
      const kept = this.root(projectId, conversationId)
      await fs.promises.rm(`${kept}.new`, { recursive: true, force: true })
      await fs.promises.rm(kept, { recursive: true, force: true })
      if (index.main === conversationId) index.main = null
      index.cleared = index.cleared.filter((one) => one !== conversationId)
      index.untold = index.untold.filter((one) => one !== conversationId)
      this.save(projectId)
      return true
    })
  }

  /**
   * Let go of the copies of a project's folder made for conversations before `before`
   * (ms): but not those of the conversations in `keep`, nor one the folder is part of
   * the way to being. A conversation whose copy goes, other than the one the folder is
   * (whose copy is the folder as it was when it was last left), is told so the next
   * time it is turned to. Resolves to how many copies went.
   */
  prune(projectId: string, before: number, keep: Set<string>): Promise<number> {
    return this.queued(projectId, async () => {
      if (!named(projectId)) return 0
      const index = this.index(projectId)
      let names: string[]
      try {
        names = await fs.promises.readdir(this.root(projectId))
      } catch {
        return 0
      }
      let gone = 0
      for (const name of names) {
        // one cut short, left behind by an app quit while it was made
        const half = name.endsWith(".new") ? name.slice(0, -4) : null
        const conversationId = half ?? name
        if (!named(conversationId) || keep.has(conversationId)) continue
        if (conversationId === index.turning) continue
        const at = path.join(this.root(projectId), name)
        // when it was made: when its conversation was last left
        const made = await fs.promises
          .stat(half ? at : path.join(at, STOOD))
          .then((stat) => stat.mtimeMs)
          .catch(() => 0)
        if (made >= before) continue
        await fs.promises.rm(at, { recursive: true, force: true })
        if (half) continue
        gone++
        if (
          conversationId !== index.on &&
          !index.cleared.includes(conversationId)
        )
          index.cleared.push(conversationId)
      }
      if (gone > 0) this.save(projectId)
      return gone
    })
  }

  /**
   * Whether a conversation's agent is to be told that its copy of the folder was let go,
   * and it carries on from the folder as another left it: it is then told.
   */
  toTell(projectId: string, conversationId: string): boolean {
    const index = this.index(projectId)
    if (!index.untold.includes(conversationId)) return false
    index.untold = index.untold.filter((one) => one !== conversationId)
    this.save(projectId)
    return true
  }

  /** A project is taken off the list: none of its versions are kept. */
  forget(projectId: string) {
    this.indexes.delete(projectId)
    fs.rmSync(this.root(projectId), { recursive: true, force: true })
  }
}
