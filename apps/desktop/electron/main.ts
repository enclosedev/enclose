// The app's own process: the window, the list of projects, and the line to the agents.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  protocol,
  safeStorage,
  shell,
  clipboard,
} from "electron"
import electronUpdater from "electron-updater"

import {
  ACCESSES,
  BOARD_HOST,
  DRAFT_HOST,
  CHANNEL,
  EFFORTS,
  FEATURES,
  INSPIRATION_HOST,
  MODEL_SCHEME,
  PICTURE_HOST,
  OWN_SCENE,
  PROVIDERS,
  SCENE_HOST,
  type BenchStarted,
  type BoardSummary,
  type FirmwareSummary,
  type GroupAsked,
  type GuideSummary,
  type Looks,
  type BlendMaking,
  type Manner,
  type Commands,
  type ModelSource,
  type ObjectRef,
  type PartNote,
  type PermissionAnswer,
  type Porting,
  type Project,
  type Quote,
  type ReferenceSource,
  type Seen,
  type Settings,
  type ToolSource,
  type WebSave,
  type Undone,
  type Update,
  type Vec3,
  type ViewportAsked,
  type ViewportRequest,
  type ViewportResponse,
  VERSIONS_KEPT_DAYS,
} from "../shared/api"
import type { PluggedBoard } from "../shared/devices-format"
import type { ProjectMap } from "../shared/map-format"
import { BOARD_FOLDER, builtOf } from "../shared/board-format"
import { benchKey, MOST_NAME, MOST_SHARED, WATCH } from "../shared/bench-format"
import {
  DECISIONS,
  FIRMWARE_FOLDER,
  FIRMWARE_NAME,
  type Decision,
} from "../shared/firmware-format"
import { archiveOf, EXAMPLES, EXAMPLES_URL } from "../shared/examples"
import {
  INSPIRATION_FOLDER,
  isPictureFile,
  pastedLink,
} from "../shared/inspiration-format"
import { WEB_FOLDER } from "../shared/manifest-format"
import { PICTURE_TYPES } from "../shared/pictures"
import {
  COLOURS_FILE,
  coloursFile,
  readColours,
  readLooks,
} from "../shared/colours-format"
import {
  readTheme,
  THEME_FOLDER,
  type Defaults,
  type Theme,
} from "../shared/theme-format"
import { Analytics, INGEST, modelSaid } from "./analytics"
import { LEFT_BEHIND, unpack, type Filed } from "./archive"
import { fileGuide, guideOf, guidesIn, removeGuide } from "./assembly"
import { findBlender, moveFile } from "./blender"
import { boardsIn } from "./boards"
import {
  decideFlag,
  firmwareCounted,
  firmwareDoneSince,
  firmwareIn,
  writtenKinds,
} from "./firmware"
import { Bench } from "./bench"
import { Devices, findPython } from "./devices"
import { Ignored } from "./ignored"
import { mapOf } from "./map"
import { jlcpcbParts } from "./jlcpcb"
import { Costing } from "./board-cost"
import { Drafts } from "./drafts"
import { Previews } from "./previews"
import { changeLog } from "./gist"
import { Changes, roomTaken, tookOf } from "./changes"
import { Versions } from "./versions"
import { Locks } from "./locks"
import { zipOf } from "./zip"
import { isRepository } from "./backup"
import { Backups } from "./backups"
import { Account, ENCLOSE_SERVER, FORMER_SERVER, SCHEME } from "./account"
import { CloudBackup } from "./cloud"
import { downloadShare, SHARE_ID, Sharing } from "./share"
import { git } from "./git"
import { MESH_FORMATS, meshFile, trianglesOf, type MeshFormat } from "./meshes"
import { followRename, listCommands, lookAtClaude } from "./claude"
import { lookAtCodex } from "./codex"
import { readTools } from "./custom-tools"
import { lookAtAntigravity } from "./antigravity"
import { lookAtGrok } from "./grok"
import { lookAtOpencode } from "./opencode"
import {
  arrange,
  bringIn,
  broughtIn,
  CAD_ENDINGS,
  modelScript,
  rearrangeBuild,
  runBuild,
  SCRIPT,
  sortOpened,
} from "./imports"
import { fetched, startFrom } from "./examples"
import {
  copyPackage,
  readEncloseFile,
  readPackageIndex,
  relink,
  writeProjects,
  type Written,
} from "./enclose-file"
import { ENCLOSE_ENDING, isEncloseFile } from "../shared/enclose-file-format"
import { archived, archiveName, GuideServer } from "./guide-page"
import { webPage, WebPreview, webScript } from "./web-export"
import { standInName } from "./names"
import { groupNameOf } from "./naming"
import { Pace } from "./pace"
import { Pictures } from "./pictures"
import { Inspiration, lookingWith } from "./inspiration"
import { linkedPicture } from "./linked-picture"
import { redrawn } from "./redrawn"
import { SaveFolder } from "./saving"
import { serveFile } from "./serve"
import {
  dropOwnSettings,
  folderName,
  folderSize,
  makeFolder,
  Projects,
  resolveInside,
} from "./projects"
import { appScenes, readScene } from "./reference"
import {
  cleanEnv,
  expandHome,
  locate,
  Providers,
  putFirstOnPath,
} from "./providers"
import { Python } from "./python"
import { stopPeers } from "./rpc"
import { SettingsStore, type Vault } from "./settings"
import {
  Threads,
  type Arranging,
  type Boarded,
  type Referenced,
} from "./threads"
import { firmwareSecrets, Secrets } from "./secrets"
import { redactSecrets } from "../shared/secrets-format"
import {
  listThemes,
  readDefaults,
  removeTheme,
  saveDefaults,
  saveTheme,
} from "./themes"
import { ToolServer } from "./tools"
import { logIn, onThisMachine, Updates, type Log } from "./update"

const HERE = import.meta.dirname
const DEV_URL = process.env.VITE_DEV_SERVER_URL
// the app's icon, in the sizes each system asks for (scripts/icons.mjs makes them)
const ICONS = path.join(HERE, "../icons")

// For checking the app without clicking through it, run from a checkout (the packaged
// app is told none of this, but where to look for its newer versions, on this machine):
//   ENCLOSE_USER_DATA=<dir>  keep state, and new projects, somewhere other than the real ones
//   --capture=<file.png>     load (window hidden), save a picture of it, quit
//   --script=<file.js>       run this in the window first; it may return a promise
//   --wait=<ms>              how long to let the window settle before each step
//   <folder or CAD file>     open it as a project, as if it were dropped on the window
//                            (this one the packaged app takes too)
//   ENCLOSE_EXAMPLES_URL=<url>  fetch the examples from there (it ends in a slash), even
//                            when the app has them beside it
//   ENCLOSE_UPDATES_URL=<url>  look there for the app's newer versions, where what `npm
//                            run dist` wrote to release/ is served, and not among its
//                            releases (the packaged app only: no other looks for any; and
//                            only at an address on this machine, 127.0.0.1 or localhost)
//   ENCLOSE_ANALYTICS_URL=<url>  send the count of how the app is used there (the
//                            ingest Worker run on this machine, say): run from a
//                            checkout it is sent nowhere otherwise
//   DO_NOT_TRACK=1           count nothing, whatever Settings says (the packaged app
//                            takes this too)
//   ENCLOSE_CLOUD_URL=<url>  sign in to an Enclose account on that server: run from a
//                            checkout, the app signs in on the one apps/cloud runs on
//                            this machine (`npm run dev` there), http://localhost:8787
const CHECKOUT = !app.isPackaged
const flag = (name: string) =>
  CHECKOUT
    ? (process.argv
        .find((a) => a.startsWith(`--${name}=`))
        ?.slice(name.length + 3) ?? null)
    : null
const CAPTURE = flag("capture")
const EXAMPLES_FROM = (CHECKOUT && process.env.ENCLOSE_EXAMPLES_URL) || null
const UPDATES_FROM = onThisMachine(process.env.ENCLOSE_UPDATES_URL)
const ANALYTICS_URL = (CHECKOUT && process.env.ENCLOSE_ANALYTICS_URL) || null
/** DO_NOT_TRACK set, as by convention (consoledonottrack.com): nothing is counted */
const DO_NOT_TRACK = ["1", "true", "yes"].includes(
  (process.env.DO_NOT_TRACK ?? "").trim().toLowerCase()
)
/**
 * A request to Enclose's server, signed in with the account's token (Authorization:
 * Bearer) and never with a cookie: none is sent, nor kept of what it answers. (Electron's
 * fetch keeps cookies, and a session cookie kept from signing in would have the server
 * ask the app's next requests for an origin, which they cannot say.)
 */
const toEnclose: typeof fetch = (url, init) =>
  net.fetch(String(url), { ...init, credentials: "omit" })

/** where the Enclose account is kept: the installed app, on Enclose's own server */
const ACCOUNT_SERVER = CHECKOUT
  ? (process.env.ENCLOSE_CLOUD_URL || "http://localhost:8787").replace(
      /\/+$/,
      ""
    )
  : ENCLOSE_SERVER
/** what the systems the app runs on are called, where the count of its use says which */
const SYSTEMS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux",
}

// The package's name for the app says how far along it is ("Enclose (Alpha)"), and that
// is what a Mac shows the app as. What the app keeps is filed under its name alone, as it
// was before the app said so: its state, in Application Support, and the key a Mac's
// keychain holds for what the settings seal. So the app goes by that name here, from
// before either is looked for, and neither is lost when what it is shown as changes.
// Run from a checkout it is shown as the one being worked on, "Enclose (Dev)", which is
// what the copy of Electron it is run as is called too (scripts/electron-name.mjs).
const SHOWN = app.isPackaged
  ? app.name
  : `${app.name.replace(/\s*\(.*\)$/, "")} (Dev)`
app.setName("Enclose")

/** How often the agents in use are looked at for a newer version, while the app is open. */
const NEWER_EVERY_MS = 6 * 60 * 60 * 1000

const ELSEWHERE = (CHECKOUT && process.env.ENCLOSE_USER_DATA) || null
if (ELSEWHERE) app.setPath("userData", ELSEWHERE)
/**
 * Whether the projects from before there were packages are brought into them, and the
 * folders the user opens where they are copied in (packages.ts). Not by a run from a
 * checkout that keeps its state where the installed app does, unless asked
 * (ENCLOSE_PORT=1): its projects are the user's own.
 */
const PORT =
  app.isPackaged || ELSEWHERE !== null || process.env.ENCLOSE_PORT === "1"

protocol.registerSchemesAsPrivileged([
  {
    scheme: MODEL_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

const MIME: Record<string, string> = {
  ".glb": "model/gltf-binary",
  ".json": "application/json",
  ".step": "model/step",
  ".stp": "model/step",
  ".stl": "model/stl",
  ".obj": "model/obj",
  // (the pictures put with messages: see shared/pictures.ts)
  ...Object.fromEntries(
    Object.entries(PICTURE_TYPES).map(([type, ending]) => [ending, type])
  ),
}

let win: BrowserWindow | null = null
let projects: Projects
let pictures: Pictures
let inspiration: Inspiration
let threads: Threads
let drafts: Drafts
let changes: Changes
let versions: Versions
/** the conversation the window shows of each project, by project */
const showing = new Map<string, string>()
let settings: SettingsStore
let secrets: Secrets
/** where a dialog to save with opens: where the last thing was saved (see saving.ts) */
let saving: SaveFolder
/** the Blender files of each project's model being made, or last made (see makeBlend) */
const blends = new Map<string, BlendMaking>()
// where a Blender file may be put: what the app offered, or the user picked, and no
// other place the window might name
const blendPlaces = new Set<string>()
/** The endings of the files Go to folder is offered for, as counted. */
const SHOWN_ENDINGS = new Set(["step", "stl", "obj", "zip", "blend", "glb"])
/** the agents on this machine: Claude Code, Codex, Antigravity CLI, Grok, opencode */
let providers: Providers
let python: Python
/** where the app's own tools answer, for an agent that cannot be handed them */
const toolServer = new ToolServer()
/**
 * Where a project's assembly guides are served as pages, for a browser to open: each
 * from the project's folder and its model as they then are.
 */
const webPreview = new WebPreview((id) => projects.get(id)?.path ?? null)
const guideServer = new GuideServer(path.join(HERE, "guide"), (id) => {
  const project = projects.get(id)
  return project?.manifest
    ? { root: project.path, manifest: project.manifest }
    : null
})
/** the app's newer versions: none are looked for when it is run from a checkout */
let updates: Updates | null = null
/** where the updates, and the restarts and quits that put one in, are written down */
let updatesLog: Log | null = null
/** the Enclose account, from Settings, Account */
let account: Account | undefined
/** the projects backed up on Enclose Cloud, for that account */
let cloud: CloudBackup | undefined
/** the groups shared on Enclose Cloud, from that account */
let sharing: Sharing | undefined
/** shares the app was handed (enclose://add) before it was ready to add them */
const sharesWaiting: string[] = []
/** an enclose:// link the app was opened by before the account was there to be told */
let linkWaiting: string | null = null
/** files a Mac handed the app to open before it was ready to (an Enclose file, double-clicked) */
const filesWaiting: string[] = []
/** whether the app is ready to open what it is handed, as it comes */
let opening = false
let backups: Backups
/** the count of how the app is used: none is kept when it is run from a checkout */
let analytics: Analytics | null = null
/**
 * Where the app's kit is, and its examples if it has them. Run from a checkout, that is
 * the top of the repository, two folders up from the app (apps/desktop). Made into a
 * package, the app carries the kit among its resources, as files of their own for Python
 * and an agent to read (scripts/dist.mjs puts it there), and has no examples beside it.
 */
const TOP = app.isPackaged
  ? process.resourcesPath
  : path.join(app.getAppPath(), "../..")
/** where the app keeps the exporter a project copies to write its model */
const KIT = path.join(TOP, "kit", "enclose.py")
/** where the examples are when the app is run from its source: at the top, in examples/ */
const EXAMPLES_HERE = path.join(TOP, "examples")
/** where the themes are, which a checkout writes and takes away (see themes.ts) */
const THEMES = path.join(TOP, THEME_FOLDER)
/** the reference scenes the app has of its own, for a model to be seen in */
const SCENES = appScenes(path.join(TOP, "kit", "scenes"))
/**
 * When the firmware of each project was last counted, for the app's usage data (ms): what
 * kit/firmware.mjs did since is a turn's work on it. From when the app was opened, at
 * first, so that nothing done before is counted.
 */
const firmwareCountedAt = new Map<string, number>()
const OPENED_AT = Date.now()

/** Count what a turn that just ended did with a project's firmware, where it did anything. */
function countFirmware(projectId: string) {
  const project = projects.get(projectId)
  if (!project) return
  const since = firmwareCountedAt.get(projectId) ?? OPENED_AT
  const done = firmwareDoneSince(project.path, since)
  firmwareCountedAt.set(
    projectId,
    Math.max(since, ...done.map((one) => one.at))
  )
  const counted = firmwareCounted(done)
  if (counted) analytics?.record("firmware worked on", counted)
  // (a flag the user decided, in the conversation, as the agent wrote it down)
  for (const one of done)
    if (one.action === "decide" && DECISIONS.includes(one.decision as Decision))
      analytics?.record("firmware flag decided", {
        decision: one.decision as Decision,
      })
}

/** what the boards cost to have made, reckoned as the window asks */
const costing = new Costing({ script: path.join(TOP, "kit", "board-cost.mjs") })

/** How many boards a board's cost may be reckoned for at the most. */
const MOST_COSTED = 100_000

/** quick looks at the boards an agent writes, as it writes them */
const previews = new Previews({
  script: path.join(TOP, "kit", "board.mjs"),
  working: (projectId) => threads?.working(projectId) ?? false,
})

/**
 * The folder a file asked for is in, by the host it is asked of: a project's model, the
 * reference scene the project has of its own, one of the app's, the pictures put with
 * the project's messages, its circuit boards, its model as an agent writes it, or the
 * pictures on its inspiration board.
 */
function servedFrom(host: string): string | null {
  const [name, kind] = host.split(".")
  if (kind === SCENE_HOST.app)
    return SCENES.find((scene) => scene.id === name)?.dir ?? null
  if (kind === DRAFT_HOST) {
    const draft = drafts.shown(name)
    return draft && path.dirname(draft)
  }
  const project = projects.get(name)
  if (kind === PICTURE_HOST) return project ? pictures.folder(project.id) : null
  if (kind === INSPIRATION_HOST)
    return project ? path.join(project.path, INSPIRATION_FOLDER) : null
  if (kind === BOARD_HOST)
    return project ? path.join(project.path, BOARD_FOLDER) : null
  const manifest =
    kind === SCENE_HOST.own ? project?.reference : project?.manifest
  return manifest ? path.dirname(manifest) : null
}

/** The circuit board a message is about, from what the window knows it by. */
function boardBy(projectId: string, board: unknown): Boarded | null {
  const project = projects.get(projectId)
  if (typeof board !== "string" || !project) return null
  const found = boardsIn(project.path).find((one) => one.id === board)
  return found ? { id: found.id, name: found.name } : null
}

/** The reference scene a message is about, from what the window knows it by. */
function referencedBy(projectId: string, scene: unknown): Referenced | null {
  if (typeof scene !== "string") return null
  if (scene === OWN_SCENE) {
    const own = projects.get(projectId)?.reference
    const name = own && readScene(own)?.name
    return own
      ? { name: typeof name === "string" ? name : "Reference scene", app: null }
      : null
  }
  const found = SCENES.find((one) => one.id === scene)
  return found ? { name: found.name, app: found.id } : null
}

const list = (): Project[] =>
  projects
    .list((id) => threads.summaries(id))
    .map((project): Project =>
      project.missing
        ? project
        : threads.lookingOver(project.id)
          ? { ...project, lookOver: "underway" }
          : // with no agent to ask, a model waits to be looked over unseen
            project.lookOver && !providers.any()
            ? { ...project, lookOver: null }
            : project
    )
    .map((project): Project => {
      if (project.missing) return project
      const { undo, redo } = changes.last(project.id, whose(project.id))
      return {
        ...project,
        // (the model as an agent writes it is loaded as one built again is)
        revision: project.revision + drafts.stamp(project.id),
        assembling: threads.assembling(project.id),
        turning: turning.has(project.id),
        undo: undo && { what: undo.what, at: undo.at, took: tookOf(undo) },
        redo: redo && {
          what: redo.what,
          at: redo.undoneAt ?? redo.at,
          took: tookOf(redo),
        },
      }
    })

/** The key that puts back what was taken back, as this system writes it. */
const REDO_KEY = process.platform === "darwin" ? "⇧⌘Z" : "Shift Ctrl Z"

/**
 * Take back what the latest turn did to a project's files, or put back what was last
 * taken back. Not while Claude is at work there, or files are being made a model of.
 * The conversation the turn was in says that it was done, and the view shows the model
 * as it then is.
 */
async function turnBack(id: string, way: "undo" | "redo"): Promise<Undone> {
  const project = projects.get(id)
  if (!project) return { ok: false, why: "nothing", files: [] }
  if (threads.jobOf(id)) return { ok: false, why: "board", files: [] }
  if (threads.working(id) || builds.has(id) || versions.busy(id))
    return { ok: false, why: "busy", files: [] }
  // the manifest goes last: its being written is what the view loads the rest again for
  const manifest =
    project.manifest && path.relative(project.path, project.manifest)
  let outcome: Awaited<ReturnType<Changes["undo"]>>
  try {
    outcome = await changes[way](id, project.path, manifest, whose(id))
  } catch (error) {
    // Part of it may have been written: the model is loaded again as it now is. (The
    // change is still the latest, but the files it would be taken back from are not
    // all as it left them now, which is said if it is tried again.)
    projects.refresh(id)
    projects.changed(id)
    return {
      ok: false,
      why: "failed",
      files: [],
      detail: error instanceof Error ? error.message : String(error),
    }
  }
  if (!outcome.ok) return outcome
  const { change } = outcome
  // (what was asked, without the stop it may end in: the line has its own)
  const what = change.what.replace(/[\s.,;:!?…]+$/, "")
  threads.noted(
    id,
    change.conversationId,
    way === "undo"
      ? `Undid “${what}”. ${REDO_KEY} puts it back.`
      : `Redid “${what}”.`
  )
  // the model may be somewhere else now, or nowhere; and if its manifest was not one of
  // the files, nothing has said that the rest of them changed
  projects.refresh(id)
  if (!change.files.some((file) => file.path === manifest)) projects.changed(id)
  broadcast()
  // the project's history has it too, as one more step: what was pushed stays as it was
  void backups.record(id, {
    what: `${way === "undo" ? "Undid" : "Redid"} “${change.what}”`,
    conversation: null,
    conversationId: whose(id) ?? null,
  })
  analytics?.record("change turned back", { way })
  return { ok: true, what: change.what }
}
const send = (channel: string, ...args: unknown[]) => {
  // what is held back of a conversation's items is told before anything else is
  if (channel !== CHANNEL.threadItem) pace.flush()
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}
/** The items of the conversations, as they come: a message being written at a steady pace. */
const pace = new Pace((projectId, conversationId, item) =>
  send(CHANNEL.threadItem, projectId, conversationId, item)
)
/**
 * How long what the conversations are doing waits before the window is told of it, ms:
 * a turn says something new many times a second, and the list it is told of is all the
 * projects, with every conversation of each.
 */
const SUMMARIES_MS = 150
let summing: NodeJS.Timeout | null = null
/** where the conversations stood as the window was last told of the projects */
let stood = ""
const broadcast = () => {
  if (summing) clearTimeout(summing)
  summing = null
  stood = threads.standing()
  send(CHANNEL.projectsChanged, list())
}
/**
 * Tell the window of the projects soon: at once where a conversation has begun or ended,
 * waits on the user, or has something new waiting to be said (see `standing`), and
 * otherwise once what the conversations are doing has settled for a moment.
 */
function broadcastSoon() {
  if (threads.standing() !== stood) return broadcast()
  summing ??= setTimeout(broadcast, SUMMARIES_MS)
}
/**
 * The app opened by an enclose:// link: the sign-in page handing back a sign-in. (On a
 * Mac it comes as an event; elsewhere as what a second start of the app was given.)
 */
function linked(url: string) {
  if (!url.startsWith(`${SCHEME}://`)) return
  // a share's Add to Enclose, from its page
  const add = /^enclose:\/\/add\/([^/?#]+)\/?$/.exec(url)
  if (add) {
    if (!SHARE_ID.test(add[1])) return
    if (opening) void addShared(add[1])
    else sharesWaiting.push(add[1])
    return
  }
  if (!account) {
    linkWaiting = url
    return
  }
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
  void account.link(url)
}

/**
 * A group shared on Enclose Cloud, added to the app (by its page's Add to Enclose): its
 * Enclose file downloaded, and opened as one would be. What went wrong is said.
 */
async function addShared(id: string) {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
  let scratch: string | null = null
  try {
    const got = await downloadShare(ACCOUNT_SERVER, id, toEnclose)
    scratch = got.scratch
    const first = await openEnclosed(got.file, "share link")
    showProject(first)
  } catch (error) {
    console.error("[share]", error)
    if (win && !CAPTURE)
      await dialog.showMessageBox(win, {
        type: "info",
        message: "The shared project could not be added",
        detail: error instanceof Error ? error.message : String(error),
      })
  } finally {
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true })
  }
}

/** A group's projects, as sharing it has them: null where it has none here. */
function groupToShare(id: string) {
  const together = list().filter(
    (one) => one.group.id === id && projects.get(one.id)
  )
  if (together.length === 0) return null
  return {
    name: together[0].group.name,
    projects: together.map((one) => {
      const project = projects.get(one.id)!
      return {
        id: one.id,
        name: one.name,
        path: project.path,
        manifest: project.manifest,
      }
    }),
  }
}

/** The projects as backing them up has them. */
function backed() {
  return projects.ids().flatMap((id) => {
    const project = projects.get(id)
    return project
      ? [
          {
            id,
            path: project.path,
            name: project.name ?? path.basename(project.path),
            manifest: project.manifest,
            build: project.build,
            // (projects made before `made` was kept are known by a name of their own)
            made: project.made ?? project.name !== undefined,
            kept: project.kept === true,
          },
        ]
      : []
  })
}

// --- a project as each of its conversations has it ------------------------------------

/**
 * The conversation a project's folder is as only it has it, where each has the project
 * its own way: what can be taken back there is what that conversation's turns did.
 */
const whose = (id: string): string | undefined =>
  settings.get().versions ? (versions.on(id) ?? undefined) : undefined

/** How long after the last colour given by hand they go into the project's history, ms. */
const COLOURS_KEPT_AFTER = 4000
const colouring = new Map<string, NodeJS.Timeout>()

/**
 * Have the colours given a project's parts by hand go into its history, a moment after
 * the last of them: unless Claude is at work in it, or its folder is becoming another
 * conversation's, where the commit that comes of that takes them in with the rest.
 */
function keepColours(id: string) {
  clearTimeout(colouring.get(id))
  colouring.set(
    id,
    setTimeout(() => {
      colouring.delete(id)
      if (threads.working(id) || versions.busy(id)) return
      void backups.record(id, {
        what: "Recolored parts by hand",
        conversation: null,
        conversationId: whose(id) ?? null,
      })
    }, COLOURS_KEPT_AFTER)
  )
}

/**
 * Have a project's folder be one of its conversations': put as that one left it, where
 * each has the project its own way, and the view told to show the model as it then is.
 * Resolves to whether the folder is that conversation's alone. Rejects, in words to
 * show, where the folder could not be copied aside or put as that one left it: the
 * window is not told it was.
 */
async function turnTo(id: string, conversationId: string): Promise<boolean> {
  if (!projects.get(id)) return false
  // the view says the model is about to be another, for as long as that takes
  const another = versions.on(id) !== conversationId
  if (another) {
    turning.add(id)
    broadcast()
  }
  try {
    return await turningTo(id, conversationId)
  } finally {
    // (where it was not told already, with the model it was turned to)
    if (another && turning.delete(id)) broadcast()
  }
}

/** The projects whose folder is being made another conversation's (see turnTo). */
const turning = new Set<string>()

async function turningTo(id: string, conversationId: string): Promise<boolean> {
  const kept = settings.get().versions
  // What was asked to be committed of the folder as it is goes in first, on the branch
  // of the conversation it is now: it is that one's, and not the one's it is to be.
  if (kept && versions.on(id) !== conversationId) await backups.committed(id)
  const project = projects.get(id)
  if (!project) return false
  const turned = await versions.turnTo(id, conversationId, project.path, {
    kept,
    last: project.manifest && path.relative(project.path, project.manifest),
  })
  if (!turned || !kept || !projects.get(id)) return kept
  // told in the same breath as the model it was turned to, not a moment before it
  turning.delete(id)
  // what was done to the model by hand goes the way its files went
  send(CHANNEL.versionsTurned, id, turned)
  // (one whose copy was let go carries on from the folder as it is: it says so)
  if (turned.cleared)
    threads.noted(
      id,
      conversationId,
      "This version’s saved copy of the project was cleared to free up space, so it continues from the model as it is now. Its earlier turns can’t be undone."
    )
  if (turned.restored) {
    // the model may be somewhere else now, or nowhere; and nothing has said that its
    // files changed, if its manifest is the same in both
    projects.refresh(id)
    projects.changed(id)
  } else broadcast()
  return kept
}

/**
 * The conversation each project's folder could not be made, the last time the window
 * showed it: it is not tried again by itself, to be said again at every turn of
 * anything, but once another is shown, or a message is sent in it.
 */
const unturned = new Map<string, string>()

/**
 * Have each project's folder be the conversation's that the window shows of it, where
 * it is not already: but not while Claude is at work there, or files are being made a
 * model of. It is seen to when that is over. Where it cannot be done, the conversation
 * says why.
 */
function follow() {
  // (turns stopped for the app to be quit end with nothing to be turned to)
  if (leaving !== null) return
  // (and a folder that waited for a turn to end can be moved now)
  tidy()
  for (const [id, conversationId] of showing) {
    if (versions.on(id) === conversationId) continue
    if (unturned.get(id) === conversationId) continue
    if (threads.working(id) || builds.has(id)) continue
    if (!threads.has(id, conversationId)) {
      showing.delete(id)
      continue
    }
    void turnTo(id, conversationId).then(
      () => {
        if (unturned.get(id) === conversationId) unturned.delete(id)
      },
      (error: unknown) => {
        unturned.set(id, conversationId)
        threads.noted(
          id,
          conversationId,
          error instanceof Error ? error.message : String(error),
          "error"
        )
      }
    )
  }
}

/** What a conversation goes by, at the top of it: its name, or which version it is. */
function versionName(id: string, conversationId: string): string {
  const one = threads.summaries(id).find((c) => c.id === conversationId)
  return one ? (one.name ?? `Version ${one.version}`) : "this version"
}

/**
 * Discard a version of a project, once the user says yes to it: its conversation, and
 * the copy of the folder it had. Not the main version, nor one being answered or making
 * a board, nor where versions are not kept. Where the folder is the one discarded, it is
 * first put as the main version left it. Its history stays on its branch. Resolves to the
 * conversation to show in its place, or null where nothing was discarded.
 */
async function discardVersion(
  id: string,
  conversationId: string
): Promise<string | null> {
  const project = projects.get(id)
  if (!project || !settings.get().versions) return null
  const summary = threads.summaries(id).find((c) => c.id === conversationId)
  const main = threads.main(id)
  if (
    !summary ||
    summary.main ||
    !main ||
    summary.status !== "idle" ||
    summary.job
  )
    return null
  if (win && !CAPTURE) {
    const { response } = await dialog.showMessageBox(win, {
      type: "warning",
      message: `Discard “${versionName(id, conversationId)}”?`,
      detail: `Its conversation and its version of the model will be removed from Enclose. ${
        project.kept
          ? "Its history stays in the project’s git history, on a branch of its own."
          : "This can’t be undone."
      }`,
      buttons: ["Discard", "Cancel"],
      defaultId: 1,
      cancelId: 1,
    })
    if (response !== 0) return null
  }
  // the folder is put as the main version left it first, where it is this one's
  if (versions.on(id) === conversationId) {
    if (threads.working(id) || builds.has(id)) return null
    try {
      await turnTo(id, main)
    } catch (error) {
      if (win && !CAPTURE)
        void dialog.showMessageBox(win, {
          type: "info",
          message: "The version could not be discarded",
          detail: error instanceof Error ? error.message : String(error),
        })
      return null
    }
    if (versions.on(id) === conversationId) return null
  }
  const left = threads.discard(id, conversationId)
  if (!left) return null
  for (const picture of left) pictures.drop(id, picture.id)
  await versions.discard(id, conversationId)
  if (showing.get(id) === conversationId) showing.set(id, main)
  if (unturned.get(id) === conversationId) unturned.delete(id)
  analytics?.record("version discarded")
  broadcast()
  return main
}

/**
 * Make a version the project's main one: so the app has it, and its history is the
 * main branch of the project's from now on, where the app keeps that. Whether it is.
 */
async function makeMainVersion(
  id: string,
  conversationId: string
): Promise<boolean> {
  if (!projects.get(id) || !settings.get().versions) return false
  if (!threads.has(id, conversationId)) return false
  const was = threads.main(id)
  if (was === conversationId) return true
  versions.setMain(id, conversationId)
  analytics?.record("version made main")
  broadcast()
  await backups.madeMain(id, {
    conversationId,
    was,
    titleOf: (one) => versionName(id, one),
  })
  return true
}

// --- letting go of what is kept of the versions, once it is old ------------------------

const DAY_MS = 24 * 60 * 60 * 1000
/** How often what is kept of the versions is looked over for what has grown old, ms. */
const TIDY_EVERY_MS = 6 * 60 * 60 * 1000
/** The last tidying asked for, which the next waits for. */
let tidied: Promise<{ copies: number; changes: number }> = Promise.resolve({
  copies: 0,
  changes: 0,
})

/**
 * Let go of what is kept of each project's versions from before `before` (ms), as long
 * ago as the settings say unless told otherwise: the copies of the folder made for the
 * conversations left then (see versions.ts), and the turns had then, which can no
 * longer be taken back (see changes.ts). Not the copy of the main version, of the one
 * on screen, or of one whose agent is at work or making a board, nor of one carried on
 * since. A project the agent is at work in, or whose folder is being made a model of
 * or turned, is left for the next time. Resolves to how many copies and turns went.
 */
function tidyVersions(before?: number) {
  const run = async () => {
    const since =
      before ?? Date.now() - settings.get().versionsKeptDays * DAY_MS
    let copies = 0
    let changed = 0
    for (const project of list()) {
      // (quitting, nothing more is begun)
      if (leaving !== null) break
      const { id } = project
      if (
        threads.working(id) ||
        builds.has(id) ||
        versions.busy(id) ||
        turning.has(id)
      )
        continue
      const keep = new Set<string>(
        threads
          .summaries(id)
          .filter(
            (one) =>
              one.main ||
              one.status !== "idle" ||
              one.job ||
              one.updatedAt >= since
          )
          .map((one) => one.id)
      )
      const shown = showing.get(id)
      if (shown) keep.add(shown)
      try {
        changed += await changes.prune(id, since)
        copies += await versions.prune(id, since, keep)
      } catch (error) {
        console.error("[versions]", error)
      }
    }
    // what can be taken back is not what it was
    if (copies + changed > 0) broadcast()
    return { copies, changes: changed }
  }
  const safely = () =>
    run().catch((error: unknown) => {
      console.error("[versions]", error)
      return { copies: 0, changes: 0 }
    })
  tidied = tidied.then(safely)
  return tidied
}

/**
 * How much room what is kept of the versions takes, in bytes: their copies, and what
 * can be taken back. (Copies that share what they have are counted whole.)
 */
async function versionsRoom(): Promise<number> {
  const data = app.getPath("userData")
  const [kept, copies] = await Promise.all([
    roomTaken(path.join(data, "changes")),
    roomTaken(path.join(data, "versions")),
  ])
  return kept + copies
}

// --- questions to the window about its viewport ---------------------------------------

let requests = 0
const waiting = new Map<
  number,
  {
    resolve: (data: unknown) => void
    reject: (error: Error) => void
    timer: NodeJS.Timeout
  }
>()

function askViewport(
  projectId: string,
  asked: ViewportAsked
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (!win || win.isDestroyed())
      return reject(new Error("The app window is closed."))
    // A tool just written may not have been noticed yet: the window is told of the
    // project's tools as they now are before it is asked about them.
    if (asked.kind === "tools" || asked.kind === "tool") {
      projects.refresh(projectId)
      broadcast()
    }
    const id = ++requests
    const timer = setTimeout(() => {
      waiting.delete(id)
      reject(new Error("The viewport did not answer."))
    }, 15_000)
    waiting.set(id, { resolve, reject, timer })
    const request: ViewportRequest = { id, projectId, ...asked }
    send(CHANNEL.viewportRequest, request)
  })
}

// --- the window -----------------------------------------------------------------------

/** How often the projects are looked at again as the window is gone back to, at most, ms. */
const LOOK_AGAIN_MS = 2000
let lookedAgain = 0
/** the projects still to be looked at again, after the window was last gone back to */
let behind: string[] = []
/** of those looked at so far, whether any was not as it was */
let behindChanged = false

/**
 * Look at the projects again, as the window is gone back to: for each one's folder,
 * which may have gone or come back meanwhile, and at once into those the window has
 * shown, for their models. The rest are looked into after, one at a time, in the app's
 * own time, and the window is told of them again if any of that changed.
 */
function lookAgain() {
  const now = Date.now()
  if (now - lookedAgain < LOOK_AGAIN_MS) return
  lookedAgain = now
  projects.lookForFolders()
  for (const id of showing.keys()) projects.refresh(id)
  broadcast()
  const already = behind.length > 0
  behind = projects.ids().filter((id) => !showing.has(id))
  if (!already) setTimeout(lookBehind)
}

function lookBehind() {
  const id = behind.shift()
  if (id === undefined) return
  if (projects.refresh(id)) behindChanged = true
  if (behind.length > 0) return void setTimeout(lookBehind)
  if (behindChanged) broadcast()
  behindChanged = false
}

function createWindow(openProject: string | null) {
  win = new BrowserWindow({
    width: 1512,
    height: 982,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: "#171717",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 18, y: 18 },
    // Elsewhere the menu a Mac keeps at the top of the screen is a bar across the top of
    // the window, in the system's colours: kept out of sight, with its shortcuts still
    // working, and shown while Alt is held.
    autoHideMenuBar: process.platform !== "darwin",
    // what a taskbar shows for the window; a Mac shows the app's own icon, in its Dock
    icon: path.join(
      ICONS,
      process.platform === "win32" ? "icon.ico" : "icon-512.png"
    ),
    webPreferences: {
      preload: path.join(HERE, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // a hidden window still has to draw for --capture
      backgroundThrottling: !CAPTURE,
    },
  })
  const window = win
  if (!CAPTURE) window.once("ready-to-show", () => window.show())
  window.on("closed", () => {
    if (win === window) win = null
  })
  // Elsewhere than on a Mac, closing the window quits the app: what that would stop is
  // asked about first, with the window still there to go back to.
  window.on("close", (event) => {
    if (process.platform === "darwin" || leaving === "now") return
    if (busyCount() === 0) return
    event.preventDefault()
    app.quit()
  })
  // branches get switched and models rebuilt while the app is in the background
  window.on("focus", lookAgain)

  // links in Claude's answers open in the browser; the window itself never navigates away
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: "deny" }
  })
  window.webContents.on("will-navigate", (event, url) => {
    if (url === window.webContents.getURL()) return
    event.preventDefault()
    if (/^https?:/.test(url)) void shell.openExternal(url)
  })

  const hash = openProject ? `#project=${openProject}` : ""
  if (DEV_URL) void window.loadURL(DEV_URL + hash)
  else
    void window.loadFile(path.join(HERE, "../dist/index.html"), {
      hash: hash.slice(1),
    })

  if (CAPTURE) void capture(window, CAPTURE)
}

/**
 * Say, once the window is up, what of what the app keeps could not be read as it was
 * opened, and was moved aside rather than written over: one line for each such file.
 */
function unreadable(...said: (string | null | false)[]) {
  const lines = said.filter((line): line is string => Boolean(line))
  const window = win
  if (lines.length === 0 || !window || CAPTURE) return
  window.once("ready-to-show", () => {
    if (window.isDestroyed()) return
    void dialog.showMessageBox(window, {
      type: "warning",
      message: "Some of what Enclose keeps could not be read",
      detail: lines.join("\n\n"),
      buttons: ["OK"],
    })
  })
}

async function capture(window: BrowserWindow, file: string) {
  const wait = Number(flag("wait") ?? 2000)
  const settle = () => new Promise((resolve) => setTimeout(resolve, wait))
  try {
    await new Promise<void>((resolve) =>
      window.webContents.once("did-finish-load", () => resolve())
    )
    await settle()
    const script = flag("script")
    if (script) {
      const result: unknown = await window.webContents.executeJavaScript(
        fs.readFileSync(script, "utf8"),
        true
      )
      console.log(`[script] ${JSON.stringify(result)}`)
      await settle()
    }
    fs.writeFileSync(file, (await window.webContents.capturePage()).toPNG())
  } catch (error) {
    console.error("[capture]", error)
    process.exitCode = 1
  }
  app.quit()
}

/**
 * Make the folder for a new project, where new projects go, and say what the project is
 * called for now: a stand-in, until what is made in it gives it a name. The folder is
 * named to match (see `folderName`), numbered if the same name comes up twice in a
 * minute.
 */
function newFolder(): { dir: string; name: string } {
  const name = standInName()
  const base = folderName(name, new Date())
  return { dir: makeFolder(settings.get().projectsFolder, base), name }
}

/**
 * What of a project's folder a project begun from it does not have: its history, which
 * the new one keeps for itself, and the Pythons made in it, which work only where they
 * were made.
 */
const NOT_COPIED = new Set([...LEFT_BEHIND, ".git", ".venv", "venv"])

/**
 * Make a new project, as one is made from the welcome screen: a folder where new projects
 * go, under a stand-in name until what is made in it gives it one, with its history kept
 * from the start. It is empty, or begun with a copy of another project's files (`from`),
 * its model with them: made, where that has none built. It goes in a group already
 * listed (`into`), or in a new one of its own. Returns its id.
 *
 * The copy is the app's, which goes by its own settings for Claude Code without asking
 * (see projects.ts): it has those of the other project only where that went by them.
 */
function startProject(
  from: { path: string; name: string; ownSettings: boolean } | null,
  how: "new" | "conversation",
  into: string | null = null
): string {
  let made: { dir: string; name: string }
  if (from) {
    const name = standInName()
    const { projectsFolder } = settings.get()
    made = {
      dir: startFrom(
        from.path,
        name,
        projectsFolder,
        KIT,
        new Date(),
        NOT_COPIED
      ),
      name,
    }
    if (!from.ownSettings) dropOwnSettings(made.dir)
  } else made = newFolder()
  const id = projects.add(made.dir, { name: made.name, standIn: true }, into)
  void backups.prepare(
    id,
    from ? `Started from ${from.name}` : "Started in Enclose"
  )
  analytics?.record("project added", {
    from: how,
    ...(how === "conversation" && { copy: from !== null }),
    ...(how === "new" && { grouped: into !== null }),
  })
  if (from && !projects.get(id)?.manifest) makeModel(id)
  return id
}

/**
 * A project's folder was renamed: what Claude Code keeps of it, in its home wherever the
 * user has that, follows it there.
 */
function followFolder(from: string, to: string) {
  followRename(
    from,
    to,
    expandHome(settings.provider("claude").home) || undefined
  )
}

/**
 * Whether nothing is at work in a project's folder, nor about to be: no turn of an agent
 * or job on a board, no build, no version being put in place or kept. Then its folder
 * can be moved (see `tidy`).
 */
function atRest(id: string): boolean {
  return !(
    threads.working(id) ||
    builds.has(id) ||
    forPython.has(id) ||
    versions.busy(id) ||
    turning.has(id) ||
    colouring.has(id)
  )
}

/** whether the folders are being seen to, and whether they are to be again after */
let tidying = false
let tidyAgain = false
/** when they are looked at again, where something waits for a project to be at rest */
let tidyLater: NodeJS.Timeout | null = null

/**
 * See that each project's folder is in its group's package, called as its group is
 * (projects.ts, `settle`): after a group is renamed, a project is put in another, or a
 * folder is opened. Not while Enclose Cloud is backing up or restoring, or a group is
 * being shared, which read the folders where they were; and only in groups at rest.
 * What has to wait is looked at again in a while, and as each turn ends.
 */
function tidy() {
  if (tidying) {
    tidyAgain = true
    return
  }
  if (tidyLater) clearTimeout(tidyLater)
  tidyLater = null
  const cloudBusy =
    cloud && !["idle", "failed", "full"].includes(cloud.state.state)
  if (cloudBusy || sharing?.state.working) {
    tidyLater = setTimeout(tidy, TIDY_AGAIN_MS)
    return
  }
  tidying = true
  void projects
    .settle(atRest, followFolder, { port: PORT })
    .catch((error: unknown) => console.error("[packages]", error))
    .finally(() => {
      tidying = false
      if (tidyAgain) {
        tidyAgain = false
        tidy()
      } else if (projects.unsettled(PORT))
        tidyLater = setTimeout(tidy, TIDY_AGAIN_MS)
    })
}

/** How long the folders that had to wait are left before they are looked at again. */
const TIDY_AGAIN_MS = 5000

/** How far the projects from before there were packages are brought into them: null once they are. */
let porting: Porting | null = null
/** The least time the window says so: however quick it is, it can be read. */
const PORTING_SHOWN_MS = 1500
/** The most the window is waited for, to say so, before it is begun on all the same. */
const PORTING_LOAD_MS = 10_000

/**
 * Bring the projects from before there were packages into them, as the app opens after
 * it is updated (projects.ts, `settle`): before anything else is done with their folders.
 * The window is opened for it, and says so, and nothing else, until it is done; it is
 * then loaded afresh, as it would have been. What could not be brought in stays where it
 * is, and is tried again the next time.
 */
async function port() {
  const total = projects.toPort()
  porting = { done: 0, total }
  createWindow(null)
  // (begun once the window says so, which a window still loading would not)
  const window = win
  if (window)
    await new Promise<void>((resolve) => {
      const go = () => resolve()
      window.webContents.once("did-finish-load", go)
      setTimeout(go, PORTING_LOAD_MS)
    })
  const started = Date.now()
  try {
    await projects.settle(() => true, followFolder, {
      port: true,
      step: (done) => {
        porting = { done, total }
        send(CHANNEL.portingChanged, porting)
      },
    })
  } catch (error) {
    console.error("[porting]", error)
  }
  const wait = PORTING_SHOWN_MS - (Date.now() - started)
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  porting = null
  const left = projects.toPort()
  analytics?.record("projects ported", {
    projects: total - left,
    ...(left > 0 && { left }),
  })
}

// --- opening what was made elsewhere --------------------------------------------------

/** what stops the build of each project whose files are being made a model of */
const builds = new Map<string, () => void>()
/** the projects whose files wait for the app to make a Python to read them with */
const forPython = new Set<string>()

/** Say in the list how the Python the files wait for is coming on. */
function settingUp() {
  const status = python.get()
  if (status.state !== "making") return
  for (const id of forPython)
    projects.report(id, {
      state: "working",
      done: 0,
      total: null,
      settingUp: status.step,
    })
}

/** Make a model of the files brought into a project, and say in the list how it goes. */
function makeModel(id: string) {
  const project = projects.get(id)
  const command = project?.build
  if (!project || !command) return
  projects.report(id, { state: "working", done: 0, total: null })
  // Python is found on the PATH a terminal would have, which a Mac gives an app no part
  // of: looking for the agents is what takes that PATH up
  void providers.found.then(async () => {
    forPython.add(id)
    settingUp()
    const ready = await python.ready()
    forPython.delete(id)
    // taken off the list while that was waited for
    if (!projects.get(id)) return
    if (!ready) {
      const status = python.get()
      projects.report(id, {
        state: "failed",
        why: "python",
        detail:
          status.state === "failed"
            ? status.detail
            : "No Python with build123d was found.",
      })
      return
    }
    const build = runBuild(project.path, command, cleanEnv(), (done, total) =>
      projects.report(id, { state: "working", done, total })
    )
    builds.set(id, build.stop)
    void build.finished.then((failed) => {
      // stopped, with the project taken off the list: there is nobody to tell
      if (builds.get(id) !== build.stop) return
      builds.delete(id)
      projects.report(id, failed)
      follow()
      // there is a model of it now (what the build wrote is no part of the history)
      if (!failed)
        void backups.record(id, {
          what: "Built the model",
          conversation: null,
          conversationId: whose(id) ?? null,
        })
    })
  })
}

/**
 * Open folders and CAD files, however they were given: picked, dropped on the window, or
 * named on the command line. Returns the project to turn to (the last that came of it),
 * and what was given that could not be opened.
 */
function open(paths: string[]): {
  id: string | null
  refused: string[]
  enclosed: string[]
} {
  const opened = sortOpened(
    paths.map((given) => path.resolve(given)),
    (dir) => projects.knows(dir)
  )
  let id: string | null = null
  for (const dir of opened.folders) {
    const known = projects.knows(dir)
    if (!known) analytics?.record("project added", { from: "folder" })
    // (copied into a package of its own, where projects go: the folder is left as it is)
    id = projects.add(dir, undefined, null, undefined, { copy: PORT })
    // its history kept from now on, unless it is a repository of somebody's own already
    if (!known) void backups.prepare(id, "Opened in Enclose")
  }
  for (const bundle of opened.bundles) {
    const { projectsFolder, lookOver } = settings.get()
    const { dir, written } = bringIn(bundle, projectsFolder, KIT)
    analytics?.record("project added", {
      from: "files",
      files: bundle.files.length,
    })
    id = projects.add(dir, {
      name: bundle.name,
      reading: true,
      ...(lookOver ? { lookOver: written } : {}),
    })
    void backups.prepare(
      id,
      `Brought in ${bundle.files.map((file) => path.basename(file.as)).join(", ")}`
    )
    makeModel(id)
  }
  return { id, refused: opened.refused, enclosed: opened.enclosed }
}

/**
 * Make an Enclose file's projects again, in a group of their own, where new projects go:
 * a file, or a package (packages.ts) sent as it is. Each is a project made here, with its
 * history kept from now on; nothing of it is run (`received`): no build starts until the
 * user asks for something. Returns the first. A package that is one of the user's own
 * groups already is that group: its first project is returned, and nothing is made.
 */
async function openEnclosed(
  file: string,
  from: "enclose file" | "share link" = "enclose file"
): Promise<string> {
  const ours = projects.atPackage(file)
  if (ours) return ours
  const { projectsFolder } = settings.get()
  let written: Written[]
  let group: string | null
  if (fs.statSync(file).isDirectory()) {
    const index = readPackageIndex(file)
    written = await copyPackage(file, projectsFolder)
    group = index.group
  } else {
    const read = await readEncloseFile(file)
    written = writeProjects(read, projectsFolder)
    group = read.index.group
  }
  let into: string | null = null
  const ids = new Map<string, string>()
  for (const one of written) {
    // (each goes in the group's package, as it is added)
    const id = projects.add(one.dir, { name: one.name, received: true }, into)
    into ??= projects.groupOf(id)
    ids.set(one.was, id)
  }
  if (into && group) projects.renameGroup(into, group)
  // the links between them, by the ids they have here: before their history begins
  relink(
    [...ids.values()].flatMap((id) => projects.get(id)?.path ?? []),
    ids
  )
  for (const id of ids.values())
    void backups.prepare(id, `Opened from ${path.basename(file)}`)
  analytics?.record("project added", {
    from,
    projects: written.length,
  })
  // (its package called as the group is)
  tidy()
  return ids.get(written[0].was)!
}

/**
 * Open Enclose files handed to the app from outside it (double-clicked, dropped on its
 * icon, named on the command line), and turn the window to the last that opened. What
 * could not be opened is said.
 */
async function openHanded(files: string[]) {
  let last: string | null = null
  const trouble: string[] = []
  for (const file of files)
    try {
      last = await openEnclosed(file)
    } catch (error) {
      console.error("[enclose file]", error)
      trouble.push(
        `“${path.basename(file)}”: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  if (last) showProject(last)
  if (trouble.length > 0 && win && !CAPTURE)
    await dialog.showMessageBox(win, {
      type: "info",
      message:
        trouble.length === 1
          ? "The Enclose file could not be opened"
          : "Some Enclose files could not be opened",
      detail: trouble.join("\n\n"),
    })
}

/** Have the window show a project: opened for it, where there is no window. */
function showProject(id: string) {
  if (!win || win.isDestroyed()) return createWindow(id)
  if (win.isMinimized()) win.restore()
  win.focus()
  // (one still loading is told once it has loaded, and has asked for the list)
  if (win.webContents.isLoading())
    win.webContents.once("did-finish-load", () =>
      send(CHANNEL.projectsShow, id)
    )
  else send(CHANNEL.projectsShow, id)
}

/**
 * Whether a project's code may run: yes, unless it came from an Enclose file whose code
 * the user has yet to trust. Then they are asked, once, before anything of it is built
 * or run (an agent's turn, a bench test). Trusting one trusts those that came with it.
 */
async function mayRun(id: string): Promise<boolean> {
  if (!projects.codeToTrust(id)) return true
  if (!win || CAPTURE) return false
  const name = projects.listed(id)?.name ?? "this project"
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    message: `Trust the project “${name}”?`,
    detail:
      "It came from another user. Building it runs its code on this computer: its model, its circuit boards and its firmware, and whatever its agent is asked to do. Only trust it if you trust whoever made the file.",
    buttons: ["Trust and Continue", "Cancel"],
    defaultId: 1,
    cancelId: 1,
  })
  if (response !== 0) return false
  trustCode(id)
  return true
}

/** The user trusts the code of a project that came from an Enclose file. */
function trustCode(id: string) {
  if (!projects.codeToTrust(id)) return
  projects.trustCode(id)
  analytics?.record("enclose file trusted")
}

/** Paths handed to the app, as a desktop hands them: a file: URL is the file. */
function handedPaths(args: string[]): string[] {
  return args.flatMap((arg) => {
    if (arg.startsWith("file:"))
      try {
        return [fileURLToPath(arg)]
      } catch {
        return []
      }
    return arg.startsWith("-") || arg.includes("://") ? [] : [arg]
  })
}

/** A model's parts as its manifest has them, each with what its group is called. */
function partsOf(manifest: string) {
  const { parts, groups } = JSON.parse(fs.readFileSync(manifest, "utf8")) as {
    parts: { id: string; label?: string; group?: string }[]
    groups?: { id: string; label?: string }[]
  }
  return parts.map((part) => ({
    id: part.id,
    label: part.label ?? part.id,
    group:
      groups?.find((group) => group.id === part.group)?.label ??
      part.group ??
      "Parts",
  }))
}

/** A group to be named, as the window gave it: null if it is nothing that can be. */
function groupFrom(given: unknown): GroupAsked | null {
  const { title, parts, others } = (given ?? {}) as Partial<
    Record<keyof GroupAsked, unknown>
  >
  if (!Array.isArray(parts)) return null
  const named = parts.flatMap(
    (part: Partial<GroupAsked["parts"][number]> | null) =>
      typeof part?.label === "string"
        ? [
            {
              label: part.label,
              from: typeof part.from === "string" ? part.from : null,
            },
          ]
        : []
  )
  if (named.length === 0) return null
  return {
    title: typeof title === "string" ? title : null,
    parts: named,
    others: (Array.isArray(others) ? others : []).filter(
      (other): other is string => typeof other === "string"
    ),
  }
}

/** What the window gave of a model to be looked over, as far as it is what it should be. */
function seenFrom(given: unknown): Seen {
  const { pictures, parts } = (given ?? {}) as Partial<
    Record<keyof Seen, unknown>
  >
  const three = (v: unknown): Vec3 =>
    Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n))
      ? (v as Vec3)
      : [0, 0, 0]
  return {
    pictures: (Array.isArray(pictures) ? pictures : []).flatMap(
      (picture: Partial<Seen["pictures"][number]> | null) =>
        typeof picture?.data === "string" &&
        typeof picture.mimeType === "string"
          ? [
              {
                caption: String(picture.caption ?? ""),
                data: picture.data,
                mimeType: picture.mimeType,
              },
            ]
          : []
    ),
    parts: (Array.isArray(parts) ? parts : []).flatMap(
      (part: Partial<Seen["parts"][number]> | null) =>
        typeof part?.id === "string"
          ? [
              {
                id: part.id,
                label: String(part.label ?? part.id),
                group: String(part.group ?? ""),
                size: three(part.size),
                middle: three(part.middle),
                color: typeof part.color === "string" ? part.color : null,
              },
            ]
          : []
    ),
  }
}

/**
 * Have Claude look over the model of files just opened, from what the window shows of
 * it. What it makes of the parts is written into the project's model.py, which until
 * then is as the app wrote it, and the model is built again. Returns the conversation
 * that is had in, or null if the project is not waiting for this.
 */
function lookOver(id: string, seen: Seen, manner: Manner): string | null {
  const project = projects.get(id)
  const written = project?.lookOver
  // (with nothing to ask of the agent it is to be asked of, it waits until there is)
  if (!project || !written || !providers.launch(manner.provider)) return null
  try {
    const { build, manifest } = project
    if (!manifest || !build) return null
    const script = path.join(project.path, SCRIPT)
    // the parts as the files gave them: what Claude names them by, however often
    const read = partsOf(manifest)
    // the script as the app last wrote it: nothing but that is written over
    let ours = modelScript(written.title, written.files)
    // and what the project was last called from here: after the files, to begin with
    let named = written.title
    const arranging: Arranging = async (given, signal) => {
      const arranged = arrange(
        read,
        given,
        SCENES.map((scene) => scene.id)
      )
      if (fs.readFileSync(script, "utf8") !== ours)
        throw new Error(
          `The project's ${SCRIPT} has been changed since the files were opened, so it is not written over. Tell the user the names and groups you would give the parts, and that they can ask you to put them in.`
        )
      // What the project is to be called is the model's title too. It takes the place of
      // the name the project has from here, and of no other: one the user has given it
      // meanwhile stands.
      const called = projects.get(id)?.name
      const title =
        called !== undefined && called !== named
          ? called
          : (arranged.name ?? named)
      const next = modelScript(title, written.files, arranged)
      fs.writeFileSync(script, next)
      if (!rearrangeBuild(manifest, title, arranged)) {
        const building = runBuild(project.path, build, cleanEnv(), () => {})
        signal.addEventListener("abort", building.stop, { once: true })
        const failed = await building.finished
        signal.removeEventListener("abort", building.stop)
        if (failed || signal.aborted) {
          // back as it was: the model on screen is still the one that script builds
          fs.writeFileSync(script, ours)
          throw new Error(
            failed?.state === "failed" && !signal.aborted
              ? `The model would not build with these names: ${failed.detail}`
              : "Stopped."
          )
        }
      }
      ours = next
      // (the project alone is renamed: its folder is left as it is called)
      named = title
      projects.rename(id, title)
      projects.refresh(id)
      broadcast()
      return `Done: ${arranged.parts.length} parts in ${arranged.groups.length} groups (${arranged.groups.map((group) => group.label).join(", ")}).${title === called ? "" : ` The project is called "${title}" now.`} The view shows the model so.`
    }
    const into = threads.lookOver(id, seen, written.files, manner, arranging)
    if (into) analytics?.record("model looked over", mannerSaid(manner))
    return into
  } catch (error) {
    console.error("[look over]", error)
    return null
  } finally {
    // asked once, whatever came of it: from here on the model is put in order by
    // asking. (Said last, so that the project goes from waiting to being looked over
    // with nothing in between.)
    projects.lookedOver(id)
  }
}

/**
 * How the view draws a project's parts, as the window gave it: what of that reads as a
 * colour by name.
 */
function looksFrom(given: unknown): Looks {
  const colours = (given as Partial<Looks> | null)?.colours
  return {
    colours: Object.fromEntries(
      Object.entries(
        colours && typeof colours === "object"
          ? (colours as Record<string, unknown>)
          : {}
      ).filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === "string" && /^[a-z]{1,20}$/.test(entry[1])
      )
    ),
  }
}

/** A project's guide, by what it is known by, with its model's manifest: null if there is neither. */
function guideFor(id: unknown, guideId: unknown) {
  const project = projects.get(String(id))
  if (!project?.manifest) return null
  const guide = guideOf(project.path, String(guideId))
  if (!guide) return null
  return { project, guide, manifest: project.manifest }
}

/** The whole objects a message calls on, as the window gave them: those that read as one. */
const objectsFrom = (given: unknown): ObjectRef[] =>
  (Array.isArray(given) ? given : []).flatMap(
    (one: Partial<ObjectRef> | null) =>
      typeof one?.label === "string" && Array.isArray(one.parts)
        ? [
            {
              label: one.label,
              parts: one.parts.filter((id) => typeof id === "string"),
            },
          ]
        : []
  )

/** The most words picked out of a conversation that go with one message, and of any one. */
const MOST_QUOTES = 24
const MOST_QUOTED = 4000

/**
 * The words picked out of the conversation that go with a message, as the window gave
 * them, with what is said of each: those that read as that.
 */
const quotesFrom = (given: unknown): Quote[] =>
  (Array.isArray(given) ? given : [])
    .flatMap((one: Partial<Quote> | null) => {
      const quote = typeof one?.quote === "string" ? one.quote.trim() : ""
      // (a run of a test on the board, which is longer than words picked out: its end)
      const bench =
        typeof one?.bench === "string"
          ? one.bench.replace(/\s+/g, " ").trim().slice(0, MOST_NAME) || "Test"
          : null
      return quote
        ? [
            {
              quote: bench
                ? quote.slice(-MOST_SHARED)
                : quote.slice(0, MOST_QUOTED),
              text:
                typeof one?.text === "string"
                  ? one.text.trim().slice(0, MOST_QUOTED)
                  : "",
              ...(bench ? { bench } : {}),
            },
          ]
        : []
    })
    .slice(0, MOST_QUOTES)

const mannerFrom = (manner: Partial<Manner> | null): Manner => ({
  provider: PROVIDERS.find((one) => one === manner?.provider) ?? "claude",
  model: typeof manner?.model === "string" ? manner.model : null,
  effort: EFFORTS.find((effort) => effort === manner?.effort) ?? null,
  // what cannot be made out is not taken for leave to do anything
  access: ACCESSES.find((access) => access === manner?.access) ?? "edits",
})

/**
 * A model the window says an agent is to run, as it is taken: a name of a few words, or
 * nothing, which leaves it to the agent.
 */
const modelFrom = (model: unknown): string | null =>
  typeof model === "string" && /^[\w.:/@+-]{1,120}$/.test(model) ? model : null

/**
 * How a message is to be answered, as the app's count of its use has it. A model the
 * user wrote in themselves, or has from their own config, is called whatever they called
 * it, which is theirs: it is counted as one of those, and not by name (see modelSaid).
 */
const mannerSaid = ({ provider, model, effort, access }: Manner) => ({
  provider,
  model: modelSaid(provider, model, settings.provider(provider).custom),
  effort: effort ?? "default",
  access,
})

/** How long something took, in minutes to the tenth, as events say it. */
const minutesOf = (ms: number | null) =>
  ms === null ? null : Math.round(ms / 6_000) / 10

/** `open`, for the window: it is told when nothing came of what it gave. */
async function openFor(paths: string[]): Promise<Project | null> {
  let id: string | null = null
  let trouble: string | null = null
  try {
    const { id: last, refused, enclosed } = open(paths)
    id = last
    for (const file of enclosed)
      try {
        id = await openEnclosed(file)
      } catch (error) {
        console.error("[enclose file]", error)
        trouble = `“${path.basename(file)}” could not be opened. ${
          error instanceof Error ? error.message : String(error)
        }`
      }
    if (!id && !trouble && refused.length > 0)
      trouble = `Enclose opens folders, Enclose files (${ENCLOSE_ENDING}), and CAD files: STEP, STL and OBJ (${CAD_ENDINGS.join(", ")}). ${
        refused.length === 1
          ? `“${path.basename(refused[0])}” is none of them.`
          : "What was given is none of them."
      }`
  } catch (error) {
    trouble = `The files could not be copied into a new project: ${
      error instanceof Error ? error.message : String(error)
    }`
  }
  if (trouble && win && !CAPTURE)
    await dialog.showMessageBox(win, {
      type: "info",
      message: "Nothing was opened",
      detail: trouble,
    })
  return list().find((p) => p.id === id) ?? null
}

// --- wiring ---------------------------------------------------------------------------

function wire() {
  ipcMain.handle(CHANNEL.portingState, () => porting)
  protocol.handle(MODEL_SCHEME, async (request) => {
    const url = new URL(request.url)
    const from = servedFrom(url.hostname)
    const file = from && resolveInside(from, decodeURIComponent(url.pathname))
    if (!file) return new Response(null, { status: 404 })
    return serveFile(
      file,
      request,
      MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream"
    )
  })

  ipcMain.handle(CHANNEL.projectsList, () => list())
  ipcMain.handle(CHANNEL.projectsAdd, async (_, kind: unknown) => {
    if (!win) return null
    // A Mac's picker takes files and folders alike. No other system's does: there it
    // is asked for the one kind or the other.
    const picked = await dialog.showOpenDialog(win, {
      title:
        kind === "file"
          ? "Open a file"
          : kind === "folder"
            ? "Open a folder"
            : "Open a file or folder",
      buttonLabel: "Open",
      filters:
        kind === "folder"
          ? []
          : [
              {
                name: "Enclose and CAD files",
                extensions: [ENCLOSE_ENDING, ...CAD_ENDINGS].map((ending) =>
                  ending.slice(1)
                ),
              },
            ],
      properties:
        kind === "file"
          ? ["openFile", "multiSelections"]
          : kind === "folder"
            ? ["openDirectory", "createDirectory"]
            : [
                "openFile",
                "openDirectory",
                "multiSelections",
                "createDirectory",
              ],
    })
    if (picked.canceled || picked.filePaths.length === 0) return null
    return openFor(picked.filePaths)
  })
  ipcMain.handle(CHANNEL.projectsOpen, (_, paths: unknown) =>
    openFor(Array.isArray(paths) ? paths.map(String) : [])
  )
  ipcMain.handle(CHANNEL.projectsCreate, (_, group: unknown) => {
    const id = startProject(
      null,
      "new",
      typeof group === "string" ? group : null
    )
    return list().find((p) => p.id === id) ?? null
  })
  ipcMain.handle(CHANNEL.projectsExample, async (_, wanted: unknown) => {
    const example = EXAMPLES.find((one) => one.id === wanted)
    if (!example) return null
    let id: string | null = null
    let fetching = false
    try {
      let from: string | Filed[] = path.join(EXAMPLES_HERE, example.id)
      if (EXAMPLES_FROM || !fs.existsSync(from)) {
        fetching = true
        from = await unpack(
          await fetched(
            (EXAMPLES_FROM ?? EXAMPLES_URL) + archiveOf(example),
            example,
            (received) =>
              send(CHANNEL.projectsExampleProgress, example.id, received),
            (url, init) => net.fetch(String(url), init)
          )
        )
        fetching = false
      }
      const { projectsFolder } = settings.get()
      const dir = startFrom(from, example.name, projectsFolder, KIT)
      id = projects.add(dir, { name: example.name })
      void backups.prepare(id, `Started from the ${example.name} example`)
      analytics?.record("project added", {
        from: "example",
        example: example.id,
      })
      if (!projects.get(id)?.manifest) makeModel(id)
    } catch (error) {
      console.error("[example]", error)
      if (win && !CAPTURE)
        await dialog.showMessageBox(win, {
          type: "info",
          message: fetching
            ? "The example could not be downloaded"
            : "The example could not be opened",
          detail: fetching
            ? "Check your connection and try again."
            : error instanceof Error
              ? error.message
              : String(error),
        })
    }
    return list().find((p) => p.id === id) ?? null
  })
  /** A project taken off the list, with everything the app kept about it. */
  const forgetProject = (id: string) => {
    threads.forget(id)
    changes.forget(id)
    showing.delete(id)
    unturned.delete(id)
    versions.forget(id)
    pictures.forget(id)
    inspiration.forget(id)
    secrets.forget(id)
    builds.get(id)?.()
    builds.delete(id)
    projects.remove(id)
  }
  // Hidden from the sidebar, or shown there again: nothing else of them changes (their
  // folders, conversations, backups and share pages stay as they are).
  ipcMain.handle(CHANNEL.projectsHide, (_, ids: unknown, hidden: unknown) => {
    const which = Array.isArray(ids)
      ? ids.filter((id): id is string => typeof id === "string")
      : []
    if (projects.hide(which, hidden !== false))
      analytics?.record(hidden === false ? "project shown" : "project hidden", {
        projects: which.length,
      })
  })
  // Deleted for good, all of it (asked about in the window first, each thing that goes
  // ticked off: see delete-project.tsx): its folder to the Trash, what the app kept of
  // it, its backup on Enclose Cloud, and it from its group's share page (published
  // again without it, or taken down where it was the last). One on Enclose Cloud alone
  // has only its backup. What went wrong, where something did.
  ipcMain.handle(
    CHANNEL.projectsDelete,
    async (_, given: unknown): Promise<string | null> => {
      const ids = Array.isArray(given)
        ? [
            ...new Set(
              given.filter((id): id is string => typeof id === "string")
            ),
          ]
        : []
      if (ids.length === 0) return null
      const here = ids.flatMap((id) => {
        const listed = projects.listed(id)
        return listed ? [{ ...listed, group: projects.groupOf(id) }] : []
      })
      if (here.some((one) => threads.working(one.id)))
        return "An agent is at work in it. Stop it first, then delete it."
      // (the one thing that is asked of the disk: done first, each in turn, and where
      // one can't be, nothing more is: those already in the Trash are deleted, the rest
      // are as they were)
      // A group deleted whole goes to the Trash as its package, as it is in the Finder:
      // Sound speaker.enclose, and not its projects' folders one by one.
      const whole = new Map<string, string>()
      for (const group of new Set(here.map((one) => one.group))) {
        const home = group && projects.packageOf(group)
        const all = group ? projects.inGroup(group)?.projects : undefined
        if (home && all?.every((id) => ids.includes(id))) whole.set(group, home)
      }
      for (const [group, home] of whole)
        try {
          await shell.trashItem(home)
        } catch {
          const name = projects.inGroup(group)?.name ?? "The group"
          return `“${name}” couldn't be moved to the Trash, so it wasn't deleted.`
        }
      const groups = new Set<string>()
      for (const one of here) {
        if (!one.missing && !(one.group && whole.has(one.group)))
          try {
            await shell.trashItem(one.path)
          } catch {
            return `The folder of “${one.name}” couldn't be moved to the Trash, so it wasn't deleted.`
          }
        forgetProject(one.id)
        if (one.group) groups.add(one.group)
      }
      // (a package left with nothing in it is taken away)
      tidy()
      const signedIn = account?.state.state === "in"
      const backup = signedIn && cloud ? await cloud.delete(ids) : null
      // each group's share page: published again without them, or taken down where
      // none of the group is left
      let share: string | null = null
      let shared = false
      for (const group of groups) {
        if (!sharing?.state.shares[group]) continue
        shared = true
        if (projects.inGroup(group)) void sharing.publish(group)
        else share = (await sharing.stop(group)) ?? share
      }
      analytics?.record("project deleted", {
        projects: ids.length,
        here: here.length,
        shared,
      })
      if (backup)
        return `The backup couldn't be deleted from Enclose Cloud: ${backup} It's listed under Not on this computer, to try again.`
      if (share) return `The share page couldn't be taken down: ${share}`
      return null
    }
  )
  ipcMain.handle(CHANNEL.projectsShowInFolder, (_, id: unknown) => {
    const project = typeof id === "string" ? projects.get(id) : null
    // (its group's package, where it is in one: what the Finder shows of it)
    if (project)
      shell.showItemInFolder(
        (project.group && projects.packageOf(project.group)) || project.path
      )
  })
  ipcMain.handle(CHANNEL.projectsHideGroup, (_, group: unknown) => {
    const listed = typeof group === "string" ? projects.inGroup(group) : null
    if (!listed) return
    // (those whose folders were not found have cards of their own, and stay)
    const hiding = listed.projects.filter((id) => !projects.listed(id)?.missing)
    if (projects.hide(hiding, true))
      analytics?.record("project group hidden", { projects: hiding.length })
  })
  ipcMain.handle(CHANNEL.projectsPin, (_, group: string, pinned: boolean) =>
    projects.pin(String(group), pinned === true)
  )
  ipcMain.handle(
    CHANNEL.projectsRenameGroup,
    (_, group: string, name: string) => {
      projects.renameGroup(String(group), String(name))
      analytics?.record("project group renamed")
      // (its package is called as it is now)
      tidy()
    }
  )
  ipcMain.handle(
    CHANNEL.projectsMove,
    (_, id: string, group: string | null) => {
      projects.move(String(id), group === null ? null : String(group))
      analytics?.record("project moved", {
        into: group === null ? "new" : "group",
      })
      // (its folder goes in the other group's package)
      tidy()
    }
  )
  ipcMain.handle(CHANNEL.projectsRename, (_, id: string, name: string) => {
    // a folder still named after its stand-in takes the name too, unless something is
    // at work in it
    const idle = !(
      threads.working(String(id)) ||
      builds.has(String(id)) ||
      versions.busy(String(id))
    )
    projects.rename(String(id), String(name), idle ? followFolder : undefined)
    // (a group called as its project is, its package is too)
    tidy()
  })
  ipcMain.handle(
    CHANNEL.projectsTrustSettings,
    (_, id: string, trusted: unknown) =>
      projects.trust(String(id), trusted === true)
  )
  ipcMain.handle(CHANNEL.accountGet, () => account!.state)
  ipcMain.handle(CHANNEL.accountSignIn, () => account!.signIn())
  ipcMain.handle(CHANNEL.accountOpenPage, () => account!.openPage())
  ipcMain.handle(CHANNEL.accountPaste, (_, code: unknown) =>
    account!.paste(String(code))
  )
  ipcMain.handle(CHANNEL.accountCancel, () => account!.cancel())
  ipcMain.handle(CHANNEL.accountRefresh, () => account!.refresh())
  ipcMain.handle(CHANNEL.accountSignOut, () => account!.signOut())
  ipcMain.handle(CHANNEL.accountRemove, () => account!.remove())
  ipcMain.handle(CHANNEL.sharesGet, () => sharing!.state)
  ipcMain.handle(CHANNEL.sharesPublish, (_, group: unknown) =>
    typeof group === "string" ? sharing!.publish(group) : undefined
  )
  ipcMain.handle(CHANNEL.sharesStop, (_, group: unknown) =>
    typeof group === "string" ? sharing!.stop(group) : null
  )
  ipcMain.handle(CHANNEL.sharesDismiss, () => sharing!.dismiss())
  ipcMain.handle(CHANNEL.sharesOpen, (_, group: unknown) => {
    const share = typeof group === "string" && sharing!.state.shares[group]
    if (!share || !/^https?:\/\//.test(share.url)) return
    if (CAPTURE) console.log(`[open] ${share.url}`)
    else void shell.openExternal(share.url)
  })
  ipcMain.handle(CHANNEL.cloudGet, () => cloud!.state)
  ipcMain.handle(CHANNEL.cloudBackUp, () => cloud!.backUp())
  ipcMain.handle(CHANNEL.cloudStop, () => cloud!.stop())
  ipcMain.handle(CHANNEL.cloudProjects, () => cloud!.projects())
  ipcMain.handle(CHANNEL.cloudReveal, (_, file: unknown) =>
    cloud!.reveal(String(file))
  )
  ipcMain.handle(CHANNEL.cloudRestore, (_, ids: unknown) =>
    cloud!.restore(
      Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : []
    )
  )
  ipcMain.handle(CHANNEL.projectsLocate, async (_, id: unknown) => {
    // (a project whose folder was not found: the user points to where it is now)
    const project = typeof id === "string" ? projects.listed(id) : null
    if (!project?.missing || !win) return null
    const picked = await dialog.showOpenDialog(win, {
      title: `Where is “${project.name}”?`,
      buttonLabel: "Choose",
      defaultPath: path.dirname(project.path),
      properties: ["openDirectory"],
    })
    if (picked.canceled || !picked.filePaths[0]) return null
    const done = projects.relocate(
      project.id,
      picked.filePaths[0],
      followFolder
    )
    if (done === "done") analytics?.record("project located")
    return done === "taken"
      ? "That folder is another project on the list already."
      : null
  })
  ipcMain.handle(CHANNEL.projectsReveal, (_, id: string) => {
    const project = projects.get(id)
    if (project) void shell.openPath(project.path)
  })
  ipcMain.handle(
    CHANNEL.projectsTrustCode,
    async (_, id: unknown, how: unknown) => {
      const which = String(id)
      if (how === "ask") return mayRun(which)
      trustCode(which)
      return !projects.codeToTrust(which)
    }
  )
  ipcMain.handle(CHANNEL.modelRead, (_, id: string): ModelSource | null => {
    // while an agent is at work, the model as it has it written so far, where that is
    // newer than what it last built
    const draft = drafts.shown(id)
    const manifest = draft ?? projects.get(id)?.manifest
    if (!manifest) return null
    return {
      manifest: JSON.parse(fs.readFileSync(manifest, "utf8")),
      baseUrl: draft
        ? `${MODEL_SCHEME}://${id}.${DRAFT_HOST}/`
        : `${MODEL_SCHEME}://${id}/`,
    }
  })
  ipcMain.handle(
    CHANNEL.modelSaveCopy,
    async (_, id: string, file: string, name: string) => {
      const manifest = projects.get(id)?.manifest
      const source =
        manifest && resolveInside(path.dirname(manifest), String(file))
      if (!win || !source || !fs.existsSync(source)) return null
      const picked = await dialog.showSaveDialog(win, {
        defaultPath: saving.offer(path.basename(String(name))),
      })
      if (picked.canceled || !picked.filePath) return null
      await fs.promises.copyFile(source, picked.filePath)
      analytics?.record("model saved", { as: "files", files: 1 })
      return saving.saved(picked.filePath)
    }
  )
  ipcMain.handle(
    CHANNEL.modelNameGroup,
    async (_, id: string, asked: unknown): Promise<string | null> => {
      if (!projects.get(String(id))) return null
      const group = groupFrom(asked)
      if (!group) return null
      // it is the quickest of Claude Code's models that is asked
      await providers.found
      return groupNameOf(providers.launch("claude"), group)
    }
  )
  ipcMain.handle(
    CHANNEL.referenceScenes,
    (_, id: string): ReferenceSource[] => {
      const project = projects.get(String(id))
      const own = project?.reference ? readScene(project.reference) : null
      return [
        ...(project && own
          ? [
              {
                id: OWN_SCENE,
                own: true,
                manifest: own,
                baseUrl: `${MODEL_SCHEME}://${project.id}.${SCENE_HOST.own}/`,
              },
            ]
          : []),
        ...SCENES.map((scene) => ({
          id: scene.id,
          own: false,
          manifest: scene.manifest,
          baseUrl: `${MODEL_SCHEME}://${scene.id}.${SCENE_HOST.app}/`,
        })),
      ]
    }
  )
  ipcMain.handle(CHANNEL.toolsRead, (_, id: string): ToolSource[] => {
    const project = projects.get(String(id))
    return project ? readTools(project.path) : []
  })
  ipcMain.handle(CHANNEL.firmwareRead, (_, id: string): FirmwareSummary[] => {
    const project = projects.get(String(id))
    return project ? firmwareIn(project.path) : []
  })
  ipcMain.handle(
    CHANNEL.firmwareDecide,
    (_, id: string, firmware: string, flag: string, decision: unknown) => {
      const project = projects.get(String(id))
      if (!project) return { ok: false, why: "There is no such project." }
      if (!DECISIONS.includes(decision as Decision))
        return { ok: false, why: "That is not a decision." }
      const said = decideFlag(
        project.path,
        String(firmware),
        String(flag),
        decision as Decision
      )
      if (said.ok)
        analytics?.record("firmware flag decided", {
          decision: decision as Decision,
        })
      return said
    }
  )
  // The boards the user said are none of a project's, kept in the app's own data.
  const ignored = new Ignored(
    path.join(app.getPath("userData"), "devices-ignored.json")
  )
  ipcMain.handle(CHANNEL.mapRead, (_, id: string): ProjectMap | null =>
    mapOf(
      String(id),
      list(),
      settings.get().versions ? (one) => versions.on(one) : null,
      (one) => versions.copies(one),
      (one) => ignored.of(one)
    )
  )
  ipcMain.handle(
    CHANNEL.devicesIgnore,
    (_, projectId: unknown, key: unknown, ignore: unknown): boolean => {
      if (typeof projectId !== "string" || typeof key !== "string") return false
      if (!list().some((one) => one.id === projectId)) return false
      try {
        ignored.set(projectId, key, ignore === true)
        analytics?.record("firmware board ignored", {
          ignored: ignore === true,
        })
        return true
      } catch {
        return false
      }
    }
  )
  // The boards plugged in, watched while the project map shows them. One is asked what
  // it runs only while no agent is at work: one may be writing to it.
  // The tests of a firmware, run on the board plugged in from the Test card beside it:
  // none while an agent is at work, and the board's port the run's while it goes.
  const bench: Bench = new Bench({
    may: () => !threads.inTurn(),
    asking: (port): boolean => devices.isAsking(port),
    // (a secret the board says is never shown, nor put with a message: see secrets.ts)
    tell: (key, run, lines) => {
      const [project = "", firmware = ""] = key.split("\n")
      const values = secrets.everyValue(project, firmware)
      send(
        CHANNEL.benchLines,
        key,
        run,
        values.length
          ? lines.map((line) => ({
              ...line,
              text: redactSecrets(line.text, values),
            }))
          : lines
      )
    },
    ended: (key, run, end) => send(CHANNEL.benchEnded, key, run, end),
    trustFile: path.join(app.getPath("userData"), "bench-allowed.json"),
  })
  const devices: Devices = new Devices({
    busy: (port): boolean => bench.holds(port),
    may: () => !threads.inTurn(),
    known: () =>
      new Set(
        list()
          .filter((project) => !project.missing)
          .flatMap((project) => writtenKinds(project.path))
      ),
    tell: (boards) => {
      // (no window to tell: nothing to watch for)
      if (!win || win.isDestroyed()) devices.rest()
      else send(CHANNEL.devicesChanged, boards)
    },
  })
  ipcMain.handle(CHANNEL.devicesWatch, (): PluggedBoard[] => devices.watch())
  ipcMain.handle(CHANNEL.devicesRest, () => devices.rest())
  app.on("will-quit", () => {
    devices.rest()
    bench.rest()
    providers?.dispose()
  })
  const firmwareDir = (projectId: string, firmware: string) => {
    const project = projects.get(String(projectId))
    const name = String(firmware)
    return project && FIRMWARE_NAME.test(name)
      ? path.join(project.path, FIRMWARE_FOLDER, name)
      : null
  }
  ipcMain.handle(
    CHANNEL.benchStart,
    async (
      _,
      given: {
        projectId: string
        firmware: string
        port: string
        test: string
        run: string
        allow?: boolean
      }
    ): Promise<BenchStarted> => {
      const dir = firmwareDir(given?.projectId, given?.firmware)
      // a test of the firmware's own runs its scripts here: Watch only listens
      if (
        dir &&
        given.test !== WATCH &&
        !(await mayRun(String(given.projectId)))
      )
        return { ok: false, said: "The project is not trusted yet." }
      if (
        !dir ||
        typeof given.port !== "string" ||
        typeof given.test !== "string"
      )
        return Promise.resolve({
          ok: false,
          said: "That firmware is not there.",
        })
      // (a board's port, as the boards watched list it, and nothing else)
      if (!devices.list().some((one) => one.port === given.port))
        return Promise.resolve({
          ok: false,
          said: "The board is not plugged in.",
        })
      return bench
        .start({
          key: benchKey(given.projectId, given.firmware),
          run: String(given.run),
          firmwareDir: dir,
          port: given.port,
          test: given.test,
          allow: typeof given.allow === "string" ? given.allow : undefined,
        })
        .then((started) => {
          if (started.ok)
            analytics?.record("firmware test run", {
              watch: given.test === WATCH,
            })
          return started
        })
    }
  )
  ipcMain.handle(CHANNEL.benchStop, (_, projectId: string, firmware: string) =>
    bench.stop(benchKey(String(projectId), String(firmware)))
  )
  ipcMain.handle(CHANNEL.boardsRead, (_, id: string): BoardSummary[] => {
    const project = projects.get(String(id))
    return project ? boardsIn(project.path) : []
  })
  ipcMain.handle(
    CHANNEL.boardsSave,
    async (
      _,
      id: string,
      boardId: string,
      what: string,
      name: string,
      from: unknown
    ) => {
      const project = projects.get(String(id))
      const board =
        project && boardsIn(project.path).find((one) => one.id === boardId)
      if (!win || !project || !board || (what !== "gerbers" && what !== "step"))
        return null
      const source = path.join(
        project.path,
        BOARD_FOLDER,
        builtOf(board.id)[what]
      )
      if (!fs.existsSync(source)) return null
      const picked = await dialog.showSaveDialog(win, {
        defaultPath: saving.offer(path.basename(String(name))),
      })
      if (picked.canceled || !picked.filePath) return null
      await fs.promises.copyFile(source, picked.filePath)
      analytics?.record("board saved", {
        as: what,
        from: from === "card" ? "card" : "menu",
      })
      return saving.saved(picked.filePath)
    }
  )
  const jlcpcbPart = jlcpcbParts()
  ipcMain.handle(CHANNEL.boardsPart, (_, number: string) =>
    jlcpcbPart(String(number))
  )
  ipcMain.handle(
    CHANNEL.boardsCost,
    async (
      _,
      id: string,
      boardId: string,
      quantity: number,
      from: unknown
    ): Promise<string | null> => {
      const project = projects.get(String(id))
      const board =
        project && boardsIn(project.path).find((one) => one.id === boardId)
      if (!project || !board) return "There is no such board."
      if (board.built === null) return "The board has not been built yet."
      const many = Math.round(Number(quantity))
      if (!(many >= 1 && many <= MOST_COSTED))
        return "That is not a number of boards."
      const started = Date.now()
      const why = await costing.cost(project.id, project.path, board.id, many)
      analytics?.record("board cost reckoned", {
        from: from === "regenerated" || from === "quantity" ? from : "opened",
        quantity: many,
        done: why === null,
        seconds: Math.round((Date.now() - started) / 1000),
      })
      return why
    }
  )
  ipcMain.handle(CHANNEL.assemblyRead, (_, id: string): GuideSummary[] => {
    const project = projects.get(String(id))
    return project ? guidesIn(project.path) : []
  })
  ipcMain.handle(
    CHANNEL.assemblyMake,
    async (
      _,
      id: string,
      conversationId: string | null,
      of: unknown,
      given: Partial<Manner> | null
    ) => {
      const project = projects.get(String(id))
      if (!project?.manifest || !(await mayRun(project.id))) return null
      const manner = mannerFrom(given)
      const [thing] = objectsFrom(of ? [of] : [])
      const into = threads.assemble(
        project.id,
        conversationId === null ? null : String(conversationId),
        thing && thing.parts.length > 0 ? thing : null,
        manner
      )
      if (into) projects.lookedOver(project.id)
      if (into)
        analytics?.record("assembly guide asked for", {
          ...mannerSaid(manner),
          whole: thing === undefined,
        })
      return into
    }
  )
  ipcMain.handle(
    CHANNEL.assemblyOpen,
    async (_, id: string, guideId: string, looks: unknown) => {
      if (!guideFor(id, guideId)) return false
      const address = await guideServer.address(
        String(id),
        String(guideId),
        looksFrom(looks)
      )
      // (a run with nobody at it has no browser to open one in: it says where it is)
      if (CAPTURE) console.log(`[guide] ${address}`)
      else await shell.openExternal(address)
      analytics?.record("assembly guide opened")
      return true
    }
  )
  ipcMain.handle(
    CHANNEL.assemblySave,
    async (_, id: string, guideId: string, looks: unknown) => {
      const found = guideFor(id, guideId)
      if (!win || !found) return false
      const { guide, manifest } = found
      const picked = await dialog.showSaveDialog(win, {
        defaultPath: saving.offer(`${archiveName(guide)}.zip`),
        filters: [{ name: "Zip archive", extensions: ["zip"] }],
      })
      if (picked.canceled || !picked.filePath) return false
      // The parts are read from where the model's build left them, and go nowhere but
      // into the archive: nothing of a guide is copied until it is taken away.
      const files = await archived(
        guide,
        JSON.parse(await fs.promises.readFile(manifest, "utf8")),
        path.dirname(manifest),
        looksFrom(looks),
        path.join(HERE, "guide")
      )
      await fs.promises.writeFile(picked.filePath, zipOf(files))
      saving.savedIn(path.dirname(picked.filePath))
      // shown where it is: it is something to send on, or to open
      shell.showItemInFolder(picked.filePath)
      analytics?.record("assembly guide saved", { steps: guide.steps.length })
      return true
    }
  )
  ipcMain.handle(
    CHANNEL.assemblyRemove,
    async (_, id: string, guideId: string) => {
      const project = projects.get(String(id))
      // one thing at a time is done in a project's folder: not under an agent at work
      if (!project || threads.working(project.id)) return false
      // (to the system's bin, and not for good: it is the user's, and can be had back)
      const went = await removeGuide(project.path, String(guideId), (file) =>
        shell.trashItem(file)
      ).catch(() => false)
      if (!went) return false
      projects.refresh(project.id)
      broadcast()
      analytics?.record("assembly guide removed")
      return true
    }
  )
  ipcMain.handle(
    CHANNEL.modelSaveCopies,
    async (_, id: string, files: unknown, folder: string) => {
      const manifest = projects.get(id)?.manifest
      if (!win || !manifest || !Array.isArray(files)) return null
      const from = path.dirname(manifest)
      const wanted = (files as { file?: unknown; name?: unknown }[]).flatMap(
        (entry) => {
          const source = resolveInside(from, String(entry?.file))
          return source && fs.existsSync(source)
            ? [{ source, name: path.basename(String(entry?.name)) }]
            : []
        }
      )
      if (wanted.length === 0) return null
      const called =
        String(folder)
          .replace(/[\\/:]+/g, "-")
          .replace(/^\.+/, "")
          .trim() || "parts"
      const picked = await dialog.showOpenDialog(win, {
        message: `Choose where the folder "${called}" goes, with its ${wanted.length} STEP files`,
        buttonLabel: "Save here",
        defaultPath: saving.folder(),
        properties: ["openDirectory", "createDirectory"],
      })
      if (picked.canceled || !picked.filePaths[0]) return null
      // a folder of its own, numbered where the name is taken: nothing is written over
      const into = makeFolder(picked.filePaths[0], called)
      for (const { source, name } of wanted)
        await fs.promises.copyFile(source, path.join(into, name))
      analytics?.record("model saved", { as: "files", files: wanted.length })
      return saving.saved(into, picked.filePaths[0])
    }
  )
  ipcMain.handle(
    CHANNEL.modelSaveArchive,
    async (_, id: string, files: unknown, name: unknown) => {
      const manifest = projects.get(id)?.manifest
      if (!win || !manifest || !Array.isArray(files)) return null
      const from = path.dirname(manifest)
      const wanted = (files as { file?: unknown; name?: unknown }[]).flatMap(
        (entry) => {
          const source = resolveInside(from, String(entry?.file))
          return source && fs.existsSync(source)
            ? [{ source, name: path.basename(String(entry?.name)) }]
            : []
        }
      )
      if (wanted.length === 0) return null
      const picked = await dialog.showSaveDialog(win, {
        defaultPath: saving.offer(path.basename(String(name))),
      })
      if (picked.canceled || !picked.filePath) return null
      const archive = zipOf(
        await Promise.all(
          wanted.map(async ({ source, name }) => ({
            name,
            data: await fs.promises.readFile(source),
          }))
        )
      )
      await fs.promises.writeFile(picked.filePath, archive)
      analytics?.record("model saved", { as: "files", files: wanted.length })
      return saving.saved(picked.filePath)
    }
  )
  ipcMain.handle(
    CHANNEL.modelSaveMeshes,
    async (
      _,
      id: string,
      format: unknown,
      sets: unknown,
      how: unknown,
      called: unknown
    ) => {
      const manifest = projects.get(id)?.manifest
      if (
        !win ||
        !manifest ||
        !MESH_FORMATS.includes(format as MeshFormat) ||
        !Array.isArray(sets) ||
        (how !== "file" && how !== "folder" && how !== "zip")
      )
        return null
      const from = path.dirname(manifest)
      const { parts } = JSON.parse(fs.readFileSync(manifest, "utf8")) as {
        parts: { id: string; label?: string; file: string; matrix?: unknown }[]
      }
      const wanted = (sets as { name?: unknown; parts?: unknown }[]).flatMap(
        (set) => {
          const ids = Array.isArray(set?.parts) ? set.parts : []
          const of = parts.filter((part) => ids.includes(part.id))
          return of.length > 0
            ? [{ name: path.basename(String(set?.name)), parts: of }]
            : []
        }
      )
      if (wanted.length === 0 || (how === "file" && wanted.length > 1))
        return null
      const name = path.basename(String(called))
      let into: string
      if (how === "folder") {
        const picked = await dialog.showOpenDialog(win, {
          message: `Choose where the folder "${name}" goes, with its ${wanted.length} ${String(format).toUpperCase()} files`,
          buttonLabel: "Save here",
          defaultPath: saving.folder(),
          properties: ["openDirectory", "createDirectory"],
        })
        if (picked.canceled || !picked.filePaths[0]) return null
        into = picked.filePaths[0]
      } else {
        const picked = await dialog.showSaveDialog(win, {
          defaultPath: saving.offer(name),
        })
        if (picked.canceled || !picked.filePath) return null
        into = picked.filePath
      }
      // Made once where it goes is known: what goes wrong on the way is told, as the
      // file is otherwise just not there, with nothing said.
      let saved: number
      // what was made: the file, the zip, or the folder made in the one picked
      let made = into
      try {
        const read = new Map<string, Float32Array>()
        const triangles = async (part: (typeof parts)[number]) => {
          let found = read.get(part.id)
          if (!found) {
            const source = resolveInside(from, part.file)
            if (!source)
              throw new Error(`"${part.file}" is not in the model's folder`)
            const matrix = Array.isArray(part.matrix)
              ? (part.matrix as number[])
              : null
            found = trianglesOf(await fs.promises.readFile(source), matrix)
            read.set(part.id, found)
          }
          return found
        }
        const files = []
        for (const set of wanted)
          files.push({
            name: set.name,
            data: meshFile(
              format as MeshFormat,
              await Promise.all(
                set.parts.map(async (part) => ({
                  label: part.label ?? part.id,
                  triangles: await triangles(part),
                }))
              )
            ),
          })
        if (how === "file") await fs.promises.writeFile(into, files[0].data)
        else if (how === "zip") await fs.promises.writeFile(into, zipOf(files))
        else {
          const folder = makeFolder(into, name.replace(/^\.+/, "") || "parts")
          for (const file of files)
            await fs.promises.writeFile(path.join(folder, file.name), file.data)
          made = folder
        }
        saved = files.length
      } catch (error) {
        console.error("Could not save the model as meshes", error)
        if (!CAPTURE)
          void dialog.showMessageBox(win, {
            type: "error",
            message: `The ${String(format).toUpperCase()} file could not be saved`,
            detail: error instanceof Error ? error.message : String(error),
            buttons: ["OK"],
          })
        return null
      }
      analytics?.record("model saved", {
        as: "files",
        format: String(format),
        files: saved,
      })
      return saving.saved(made, how === "folder" ? into : path.dirname(into))
    }
  )
  ipcMain.handle(
    CHANNEL.modelSaveWeb,
    async (_, id: string, save: unknown): Promise<string | null> => {
      const project = projects.get(id)
      const given = save as Partial<WebSave> | null
      if (!project || !(given?.glb instanceof ArrayBuffer)) return null
      const name = path
        .basename(String(given.name))
        .replace(/^\.+/, "")
        .replace(/\.glb$/, "")
      if (!name) return null
      const page =
        given.page && Array.isArray(given.page.parts) ? given.page : null
      const folder = path.join(project.path, WEB_FOLDER)
      const at = path.join(folder, `${name}.glb`)
      let tools: ToolSource[] = []
      try {
        await fs.promises.mkdir(folder, { recursive: true })
        await fs.promises.writeFile(at, Buffer.from(given.glb))
        if (page) {
          // (the runtime, bundled by itself beside the app: see src/web/runtime.ts)
          const runtime = await fs.promises.readFile(
            path.join(HERE, "web", "runtime.js"),
            "utf8"
          )
          tools = readTools(project.path)
          await fs.promises.writeFile(
            path.join(folder, `${name}.js`),
            webScript(name, runtime, tools, page)
          )
          await fs.promises.writeFile(
            path.join(folder, `${name}.html`),
            webPage(name, page)
          )
        }
      } catch (error) {
        console.error("Could not save the model for the web", error)
        return null
      }
      // It went where the user did not pick: shown there, in Finder or the file manager.
      // Or its page is opened, served as a site would serve it: from a file, a browser
      // will not load what it loads.
      if (!CAPTURE) {
        if (page && given.open === "page")
          void shell.openExternal(
            await webPreview.address(project.id, `${name}.html`)
          )
        else shell.showItemInFolder(at)
      }
      analytics?.record("model saved", {
        as: "files",
        format: "web",
        files: page ? 3 : 1,
        tools: tools.length,
        opened: page && given.open === "page" ? "page" : "folder",
      })
      return `${WEB_FOLDER}/${name}.glb`
    }
  )
  ipcMain.handle(CHANNEL.modelBlendTarget, (_, id: string, name: unknown) => {
    const called = path.basename(String(name)).replace(/^\.+/, "") || "model"
    // nothing is asked of the agent that it could not do: Blender makes the file
    const blender = findBlender() !== null
    if (projects.get(String(id)))
      analytics?.record("blender file asked for", { blender })
    const at = saving.offer(
      called.endsWith(".blend") ? called : `${called}.blend`
    )
    blendPlaces.add(at)
    return { at, blender }
  })
  ipcMain.handle(CHANNEL.modelPickBlend, async (_, at: unknown) => {
    if (!win || typeof at !== "string") return null
    const picked = await dialog.showSaveDialog(win, {
      defaultPath: at,
      filters: [{ name: "Blender file", extensions: ["blend"] }],
    })
    if (picked.canceled || !picked.filePath) return null
    const chosen = picked.filePath.endsWith(".blend")
      ? picked.filePath
      : `${picked.filePath}.blend`
    blendPlaces.add(chosen)
    return chosen
  })
  ipcMain.handle(
    CHANNEL.modelMakeBlend,
    async (_, id: string, at: unknown, given: Partial<Manner> | null) => {
      const project = projects.get(String(id))
      if (!project?.manifest) return "There is no model to export."
      if (
        typeof at !== "string" ||
        !blendPlaces.has(at) ||
        !path.isAbsolute(at) ||
        !at.endsWith(".blend") ||
        !fs.existsSync(path.dirname(at))
      )
        return "That folder is not there any more. Choose another."
      if (threads.blending(project.id))
        return "A Blender file of this model is being made already."
      // (one agent in the folder at a time: what it reads would be changing under it)
      if (threads.working(project.id))
        return "Your agent is at work in this project. Export once it is done."
      if (!(await mayRun(project.id))) return "Trust the project first."
      const manner = mannerFrom(given)
      // made in the project's build folder, which the agent may write in whatever it
      // is let do, and moved to where the user picked by the app once it is done
      const file = `build/blender/${path.basename(at)}`
      const made = path.join(project.path, file)
      let making: BlendMaking = {
        projectId: project.id,
        at,
        since: Date.now(),
        state: "working",
        items: [],
        ended: null,
      }
      // (what the agent says comes many times a second: the window is told at a pace)
      let telling: ReturnType<typeof setTimeout> | null = null
      const tell = (now = false) => {
        blends.set(project.id, making)
        if (telling) clearTimeout(telling)
        telling = null
        if (now) send(CHANNEL.modelBlendChanged, making)
        else
          telling = setTimeout(() => {
            telling = null
            send(CHANNEL.modelBlendChanged, making)
          }, 100)
      }
      tell(true)
      void threads
        .makeBlend(project.id, file, manner, (items) => {
          making = { ...making, items }
          tell()
        })
        .then(async (outcome) => {
          let state = outcome
          if (outcome === "done")
            try {
              await moveFile(made, at)
              saving.saved(at)
            } catch {
              state = "failed"
              making = {
                ...making,
                items: [
                  ...making.items,
                  {
                    kind: "notice",
                    id: `blend-${Date.now()}`,
                    at: Date.now(),
                    tone: "error",
                    text: fs.existsSync(made)
                      ? `The file was made, but could not be moved to ${at}. It is in the project, at ${file}.`
                      : "The agent did not make the file.",
                  },
                ],
              }
            }
          making = { ...making, state, ended: Date.now() }
          tell(true)
          analytics?.record("blender file made", {
            ...mannerSaid(manner),
            outcome: state,
            seconds: Math.round((making.ended! - making.since) / 1000),
          })
        })
      return null
    }
  )
  ipcMain.handle(CHANNEL.modelStopBlend, (_, id: string) =>
    threads.stopBlend(String(id))
  )
  ipcMain.handle(
    CHANNEL.modelBlend,
    (_, id: string) => blends.get(String(id)) ?? null
  )
  ipcMain.handle(CHANNEL.modelReveal, (_, at: unknown) => {
    if (typeof at !== "string" || !saving.wasSaved(at)) return
    // (what kind of file, by its ending, of those the app saves: a folder has none)
    const ending = path.extname(at).slice(1).toLowerCase()
    analytics?.record("saved file shown", {
      as: SHOWN_ENDINGS.has(ending) ? ending : "folder",
    })
    if (fs.existsSync(at)) shell.showItemInFolder(at)
    else if (fs.existsSync(path.dirname(at)))
      void shell.openPath(path.dirname(at))
  })
  ipcMain.handle(
    CHANNEL.modelSaveDrawing,
    async (_, name: unknown, svg: unknown) => {
      if (!win || typeof svg !== "string") return false
      const picked = await dialog.showSaveDialog(win, {
        defaultPath: saving.offer(path.basename(String(name))),
        filters: [{ name: "SVG", extensions: ["svg"] }],
      })
      if (picked.canceled || !picked.filePath) return false
      await fs.promises.writeFile(picked.filePath, svg, "utf8")
      saving.savedIn(path.dirname(picked.filePath))
      analytics?.record("model saved", { as: "drawings", files: 1 })
      return true
    }
  )
  ipcMain.handle(
    CHANNEL.modelSaveDrawings,
    async (_, folder: unknown, drawings: unknown) => {
      if (!win || !Array.isArray(drawings)) return false
      const wanted = (drawings as { name?: unknown; svg?: unknown }[]).flatMap(
        (entry) =>
          typeof entry?.svg === "string"
            ? [{ name: path.basename(String(entry.name)), svg: entry.svg }]
            : []
      )
      if (wanted.length === 0) return false
      const called =
        String(folder)
          .replace(/[\\/:]+/g, "-")
          .replace(/^\.+/, "")
          .trim() || "blueprint"
      const picked = await dialog.showOpenDialog(win, {
        message: `Choose where the folder "${called}" goes, with its ${wanted.length} SVG files`,
        buttonLabel: "Save here",
        defaultPath: saving.folder(),
        properties: ["openDirectory", "createDirectory"],
      })
      if (picked.canceled || !picked.filePaths[0]) return false
      const into = makeFolder(picked.filePaths[0], called)
      for (const { name, svg } of wanted)
        await fs.promises.writeFile(path.join(into, name), svg, "utf8")
      saving.savedIn(picked.filePaths[0])
      // the folder is opened, to show what was saved and where: it was made inside the
      // one that was picked, which is not where anyone goes looking for it
      void shell.openPath(into)
      analytics?.record("model saved", {
        as: "drawings",
        files: wanted.length,
      })
      return true
    }
  )

  ipcMain.handle(
    CHANNEL.inspirationRead,
    (_, id: string, codexModel: unknown) =>
      inspiration.read(String(id), modelFrom(codexModel))
  )
  ipcMain.handle(CHANNEL.inspirationAdd, (_, id: string, picture: unknown) =>
    projects.get(String(id))
      ? inspiration.add(
          String(id),
          picture as Parameters<Inspiration["add"]>[1]
        )
      : null
  )
  ipcMain.handle(CHANNEL.inspirationFetch, (_, link: unknown) => {
    const pasted = typeof link === "string" ? pastedLink(link) : null
    return pasted
      ? linkedPicture(pasted, (url, init) => net.fetch(String(url), init))
      : null
  })
  ipcMain.handle(
    CHANNEL.inspirationSave,
    (_, id: string, board: unknown, codexModel: unknown) => {
      if (projects.get(String(id)))
        inspiration.save(String(id), board, modelFrom(codexModel))
    }
  )
  ipcMain.handle(
    CHANNEL.inspirationConfirmRemove,
    async (_, id: string, what: unknown): Promise<boolean> => {
      if (!projects.get(String(id))) return false
      const { images, groups } = (what ?? {}) as {
        images?: unknown
        groups?: unknown
      }
      const count = typeof images === "number" ? images : 0
      const titles = Array.isArray(groups)
        ? groups.filter((title): title is string => typeof title === "string")
        : []
      if (count < 1) return false
      // (a run with nobody at it has nobody to ask)
      if (!win || CAPTURE) return true
      const called = titles.map((title) => `“${title}”`)
      const { response } = await dialog.showMessageBox(win, {
        type: "warning",
        message:
          count === 1
            ? "Delete this image from the board?"
            : `Delete ${count} images from the board?`,
        detail: [
          ...(called.length > 0
            ? [
                `The ${called.length === 1 ? "group" : "groups"} ${called.length === 1 ? called[0] : `${called.slice(0, -1).join(", ")} and ${called.at(-1)}`} ${called.length === 1 ? "goes" : "go"} with ${count === 1 ? "it" : "them"}.`,
              ]
            : []),
          `${count === 1 ? "Its file goes" : "Their files go"} to the ${process.platform === "win32" ? "Recycle Bin" : "Trash"}, what was noted on ${count === 1 ? "it" : "them"} is forgotten, and the agent no longer designs by ${count === 1 ? "it" : "them"}.`,
        ].join(" "),
        buttons: ["Delete", "Cancel"],
        defaultId: 0,
        cancelId: 1,
      })
      return response === 0
    }
  )
  ipcMain.handle(CHANNEL.inspirationStop, (_, id: string) =>
    inspiration.stop(String(id))
  )
  ipcMain.handle(CHANNEL.inspirationReveal, (_, id: string, file: unknown) => {
    const project = projects.get(String(id))
    if (!project || typeof file !== "string" || !isPictureFile(file)) return
    const at = path.join(project.path, INSPIRATION_FOLDER, file)
    if (fs.existsSync(at)) shell.showItemInFolder(at)
  })
  ipcMain.handle(
    CHANNEL.inspirationSaveArchive,
    async (_, id: string): Promise<string | null> => {
      const project = projects.get(String(id))
      if (!win || !project) return null
      const folder = path.join(project.path, INSPIRATION_FOLDER)
      const { board } = inspiration.read(project.id)
      const taken = new Set<string>()
      const wanted = board.images.flatMap((image) => {
        const source = path.join(folder, image.file)
        if (!fs.existsSync(source)) return []
        const ending = path.extname(image.file)
        const stem =
          path.basename(image.name, path.extname(image.name)).trim() || image.id
        let name = `${stem}${ending}`
        for (let more = 2; taken.has(name.toLowerCase()); more++)
          name = `${stem} ${more}${ending}`
        taken.add(name.toLowerCase())
        return [{ source, name }]
      })
      if (wanted.length === 0) return null
      const picked = await dialog.showSaveDialog(win, {
        defaultPath: saving.offer(
          `${
            (project.name ?? "")
              .replace(/[^A-Za-z0-9]+/g, "-")
              .replace(/^-|-$/g, "")
              .toLowerCase() || "project"
          }-inspiration.zip`
        ),
      })
      if (picked.canceled || !picked.filePath) return null
      const archive = zipOf(
        await Promise.all(
          wanted.map(async ({ source, name }) => ({
            name,
            data: await fs.promises.readFile(source),
          }))
        )
      )
      await fs.promises.writeFile(picked.filePath, archive)
      return saving.saved(picked.filePath)
    }
  )

  ipcMain.handle(CHANNEL.picturesAdd, (_, id: string, picture: unknown) =>
    projects.get(String(id))
      ? pictures.add(String(id), picture as Parameters<Pictures["add"]>[1])
      : null
  )
  ipcMain.handle(CHANNEL.picturesDrop, (_, id: string, picture: unknown) =>
    pictures.drop(String(id), picture)
  )
  ipcMain.handle(CHANNEL.picturesRedrawn, (_, picture: unknown) =>
    redrawn(picture as Parameters<typeof redrawn>[0])
  )

  ipcMain.on(
    CHANNEL.versionsShow,
    (_, id: unknown, conversationId: unknown) => {
      if (typeof id !== "string" || typeof conversationId !== "string") return
      if (!projects.get(id)) return
      showing.set(id, conversationId)
      unturned.delete(id)
      follow()
      // the project's other conversations are read again when they are wanted
      threads.shelve(id, conversationId)
    }
  )

  ipcMain.handle(
    CHANNEL.threadItems,
    (_, id: string, conversationId: string) => {
      // (nothing held back is told after the items as they are now, to undo them)
      pace.flush()
      return threads.items(String(id), String(conversationId))
    }
  )
  ipcMain.handle(
    CHANNEL.threadSend,
    async (
      _,
      id: string,
      conversationId: string | null,
      text: string,
      notes: PartNote[] | null,
      objects: ObjectRef[] | null,
      given: Partial<Manner> | null,
      reference: unknown,
      attached: unknown,
      quotes: unknown,
      board: unknown
    ) => {
      // (what came from an Enclose file is built by the turn: its code is trusted first)
      if (!(await mayRun(String(id)))) return null
      const manner = mannerFrom(given)
      const noted = Array.isArray(notes)
        ? notes.filter((note) => note?.part?.id)
        : []
      const called = objectsFrom(objects)
      const about = referencedBy(String(id), reference)
      const shown = pictures.read(String(id), attached)
      const quoted = quotesFrom(quotes)
      const onScreen = boardBy(String(id), board)
      // answers at once, with the conversation it went into: the turn runs for as long
      // as it runs, and reports through thread items
      const into = threads.send(
        String(id),
        conversationId === null ? null : String(conversationId),
        String(text),
        noted,
        called,
        manner,
        about,
        shown,
        quoted,
        onScreen
      )
      // the user has started on the project themselves: its model is theirs to have
      // put in order, by asking
      if (into) projects.lookedOver(String(id))
      // (how it was put, and how much went with it: nothing of what it says)
      if (into)
        analytics?.record("message sent", {
          ...mannerSaid(manner),
          fresh: conversationId === null,
          notes: noted.length,
          objects: called.length,
          pictures: shown.length,
          quotes: quoted.length,
          reference: about !== null,
          board: onScreen !== null,
        })
      return into
    }
  )
  ipcMain.handle(
    CHANNEL.threadLookOver,
    async (_, id: string, seen: unknown, manner: Partial<Manner> | null) =>
      (await mayRun(String(id)))
        ? lookOver(String(id), seenFrom(seen), mannerFrom(manner))
        : null
  )
  ipcMain.handle(CHANNEL.threadStop, (_, id: string) => threads.stop(id))
  ipcMain.handle(CHANNEL.threadStopJob, (_, id: string) => threads.stopJob(id))
  ipcMain.handle(CHANNEL.threadSendNow, (_, id: string, queued: string) =>
    threads.sendNow(String(id), String(queued))
  )
  ipcMain.handle(CHANNEL.threadUnqueue, (_, id: string, queued: string) => {
    // the pictures that were to go with it are no conversation's: they are not kept
    for (const picture of threads.unqueue(String(id), String(queued)))
      pictures.drop(String(id), picture.id)
  })
  ipcMain.handle(CHANNEL.changesUndo, (_, id: string) =>
    turnBack(String(id), "undo")
  )
  ipcMain.handle(CHANNEL.changesRedo, (_, id: string) =>
    turnBack(String(id), "redo")
  )
  ipcMain.handle(
    CHANNEL.threadRename,
    (_, id: string, conversationId: string, name: string) =>
      threads.rename(String(id), String(conversationId), String(name))
  )
  ipcMain.handle(
    CHANNEL.threadDiscard,
    (_, id: string, conversationId: string) =>
      discardVersion(String(id), String(conversationId))
  )
  ipcMain.handle(
    CHANNEL.threadMakeMain,
    (_, id: string, conversationId: string) =>
      makeMainVersion(String(id), String(conversationId))
  )
  ipcMain.handle(
    CHANNEL.threadAnswer,
    (_, id: string, permissionId: string, answer: PermissionAnswer) =>
      threads.answer(id, permissionId, answer)
  )
  ipcMain.handle(
    CHANNEL.threadTell,
    (_, id: string, questionId: string, answers: unknown) =>
      threads.tell(
        String(id),
        String(questionId),
        Array.isArray(answers)
          ? answers.map((answer) => (typeof answer === "string" ? answer : ""))
          : null
      )
  )

  ipcMain.handle(
    CHANNEL.threadKeepSecret,
    async (_, id: string, itemId: string, value: unknown) => {
      if (typeof value !== "string")
        return { ok: false, why: "There is nothing in it." }
      const kept = threads.keepSecret(String(id), String(itemId), value)
      if (kept.ok) {
        analytics?.record("firmware secret kept")
        // (not left where it was copied from, for anything on the machine to read: an
        // agent's command among them; nor, on Linux, where it was selected)
        for (const board of [clipboard, clipboard.selection])
          if (board)
            await board
              .readText()
              .then((text) =>
                text.trim() === value.trim() ? board.clear() : undefined
              )
              .catch(() => {})
      }
      return kept
    }
  )
  ipcMain.handle(CHANNEL.threadSkipSecret, (_, id: string, itemId: string) =>
    threads.skipSecret(String(id), String(itemId))
  )
  ipcMain.handle(CHANNEL.secretsList, (_, id: string) => ({
    kept: secrets.list(String(id)),
    unavailable: secrets.unavailable(),
  }))
  ipcMain.handle(
    CHANNEL.secretsRemove,
    (_, id: string, firmware: string, name: string, board: unknown) => {
      const removed = secrets.remove(
        String(id),
        String(firmware),
        String(name),
        typeof board === "string" ? board : null
      )
      if (removed) analytics?.record("firmware secret removed")
      return removed
    }
  )

  ipcMain.handle(CHANNEL.providersList, () => providers.list())
  ipcMain.handle(CHANNEL.providersChange, (_, id: unknown, patch: unknown) => {
    const which = PROVIDERS.find((one) => one === id)
    // answers at once, with what was chosen: what comes of looking at the agent again,
    // where that is called for, the window hears of as it is found out. (A key this
    // machine cannot keep safely is not kept, which the window is told: it says why.)
    if (which) void providers.change(which, patch)
    const on = (patch as { enabled?: unknown } | null)?.enabled
    if (which && typeof on === "boolean")
      analytics?.record("provider switched", { provider: which, on })
    return providers.list()
  })
  ipcMain.handle(CHANNEL.providersCheck, async () => {
    await providers.check()
    return providers.list()
  })
  ipcMain.handle(CHANNEL.providersUpdate, async (_, id: unknown) => {
    const which = PROVIDERS.find((one) => one === id)
    if (!which) return { outcome: "same", version: null }
    const updated = await providers.update(which)
    analytics?.record("provider updated", {
      provider: which,
      outcome: updated.outcome,
    })
    return updated
  })
  ipcMain.handle(CHANNEL.providersInstall, async (_, id: unknown) => {
    const which = PROVIDERS.find((one) => one === id)
    if (!which) return { outcome: "failed", version: null }
    const installed = await providers.install(which)
    analytics?.record("provider installed", {
      provider: which,
      outcome: installed.outcome,
    })
    return installed
  })
  ipcMain.handle(CHANNEL.providersSignIn, async (_, id: unknown) => {
    const which = PROVIDERS.find((one) => one === id)
    if (!which) return { outcome: "failed" }
    const signedIn = await providers.signIn(which)
    analytics?.record("provider signed in", {
      provider: which,
      outcome: signedIn.outcome,
    })
    return signedIn
  })
  ipcMain.handle(CHANNEL.providersCancelSignIn, (_, id: unknown) => {
    const which = PROVIDERS.find((one) => one === id)
    if (which) providers.cancelSignIn(which)
  })
  // What Claude Code can be called on for is asked afresh each time: it changes with the
  // folder, and with what the user installs. One asking at a time for a project.
  const commands = new Map<string, Promise<Commands>>()
  ipcMain.handle(CHANNEL.claudeCommands, (_, id: string): Promise<Commands> => {
    const project = projects.get(String(id))
    if (!project) return Promise.resolve({ commands: [], skills: [] })
    let asking = commands.get(project.id)
    if (!asking) {
      asking = providers.found
        .then(() =>
          listCommands(
            providers.launch("claude"),
            project.path,
            projects.goesByOwnSettings(project.id)
          )
        )
        .finally(() => commands.delete(project.id))
      commands.set(project.id, asking)
    }
    return asking
  })

  ipcMain.handle(CHANNEL.settingsGet, (): Settings => settings.get())
  ipcMain.handle(
    CHANNEL.settingsChooseProjectsFolder,
    async (): Promise<Settings> => {
      if (!win) return settings.get()
      const picked = await dialog.showOpenDialog(win, {
        title: "Where new projects go",
        buttonLabel: "Use this folder",
        defaultPath: settings.get().projectsFolder,
        properties: ["openDirectory", "createDirectory"],
      })
      if (picked.canceled || !picked.filePaths[0]) return settings.get()
      return settings.set({ projectsFolder: picked.filePaths[0] })
    }
  )
  // (beside the app's archive where it is packed, and not in it: what opens it is
  // another program, which cannot read in there)
  ipcMain.handle(CHANNEL.settingsOpenLicenses, async () => {
    const file = app.isPackaged
      ? path.join(process.resourcesPath, "THIRD-PARTY-LICENSES.txt")
      : path.join(HERE, "THIRD-PARTY-LICENSES.txt")
    if (!fs.existsSync(file)) return false
    return (await shell.openPath(file)) === ""
  })
  ipcMain.handle(CHANNEL.settingsRevealProjectsFolder, () => {
    const { projectsFolder } = settings.get()
    fs.mkdirSync(projectsFolder, { recursive: true })
    void shell.openPath(projectsFolder)
  })
  ipcMain.handle(CHANNEL.settingsProjectsFolderSize, () =>
    folderSize(settings.get().projectsFolder)
  )
  ipcMain.handle(CHANNEL.settingsSetLookOver, (_, on: unknown): Settings =>
    settings.set({ lookOver: on === true })
  )
  ipcMain.handle(CHANNEL.settingsSetVersions, (_, on: unknown): Settings => {
    const next = settings.set({ versions: on === true })
    // what can be taken back in a project is not the same either way
    broadcast()
    return next
  })
  ipcMain.handle(
    CHANNEL.settingsSetVersionsKeptDays,
    (_, days: unknown): Settings => {
      if (
        typeof days !== "number" ||
        !Number.isInteger(days) ||
        days < VERSIONS_KEPT_DAYS.min ||
        days > VERSIONS_KEPT_DAYS.max
      )
        return settings.get()
      const next = settings.set({ versionsKeptDays: days })
      // (fewer days may make some old already)
      void tidyVersions()
      return next
    }
  )
  ipcMain.handle(CHANNEL.settingsVersionsRoom, () => versionsRoom())
  ipcMain.handle(
    CHANNEL.settingsClearVersions,
    async (): Promise<number | null> => {
      if (win && !CAPTURE) {
        const { response } = await dialog.showMessageBox(win, {
          type: "warning",
          message: "Clear the versions cache?",
          detail:
            "Every version except the main one loses its saved copy and continues from the model as it is. Earlier turns can’t be undone. Conversations stay.",
          buttons: ["Clear", "Cancel"],
          defaultId: 1,
          cancelId: 1,
        })
        if (response !== 0) return null
      }
      const { copies, changes: changed } = await tidyVersions(Date.now() + 1)
      analytics?.record("versions cleared", { copies, changes: changed })
      return versionsRoom()
    }
  )
  ipcMain.handle(CHANNEL.settingsSetAnalytics, (_, on: unknown): Settings => {
    const next = settings.set({ analytics: on === true })
    if (!next.analytics) analytics?.forget()
    return next
  })
  ipcMain.handle(
    CHANNEL.coloursSave,
    (_, projectId: unknown, given: unknown, materials: unknown): void => {
      if (typeof projectId !== "string") return
      // (each part's material is read as the file would have it)
      const looks = {
        colours: readLooks(given).colours,
        materials: readLooks(materials).materials,
      }
      if (projects.saveColours(projectId, looks)) keepColours(projectId)
    }
  )
  // (once: what the window kept itself, before the folders kept them)
  ipcMain.handle(
    CHANNEL.coloursAdopt,
    async (_, kept: unknown): Promise<string[]> => {
      if (typeof kept !== "object" || kept === null) return []
      // what could not be written where it belongs, to be tried again: not what has
      // nowhere to go any more, nor what a folder has colours of its own in place of
      const left: string[] = []
      let any = false
      for (const [key, given] of Object.entries(kept)) {
        const parts = readColours(given)
        if (Object.keys(parts).length === 0) continue
        const [projectId, conversationId] = key.split("/")
        if (conversationId !== undefined) {
          const put = await versions
            .adopt(projectId, conversationId, COLOURS_FILE, coloursFile(parts))
            .then(() => true)
            .catch(() => false)
          if (!put) left.push(key)
        } else if (projects.get(projectId) && !projects.hasColours(projectId)) {
          if (
            projects.saveColours(
              projectId,
              { colours: parts, materials: {} },
              { announce: true }
            )
          ) {
            any = true
            keepColours(projectId)
          } else left.push(key)
        }
      }
      if (any) broadcast()
      return left
    }
  )
  ipcMain.handle(CHANNEL.themesList, (): Theme[] => listThemes(THEMES))
  ipcMain.handle(CHANNEL.themesDefaults, (): Defaults => readDefaults(THEMES))
  ipcMain.handle(CHANNEL.themesSaveDefaults, (_, given: unknown): Defaults => {
    if (app.isPackaged)
      throw new Error("The app's own look is changed as it is worked on.")
    return saveDefaults(THEMES, given as Defaults)
  })
  ipcMain.handle(
    CHANNEL.themesSave,
    (_, given: unknown, replacing: unknown): Theme => {
      if (app.isPackaged)
        throw new Error("Themes are made in the app as it is worked on.")
      // what the window sends is read as a file would be, and only a theme is written
      const theme = readTheme("new", given)
      if (!theme) throw new Error("That is not a theme the app can write.")
      return saveTheme(
        THEMES,
        theme,
        typeof replacing === "string" ? replacing : undefined
      )
    }
  )
  ipcMain.handle(
    CHANNEL.themesRemove,
    async (_, id: unknown): Promise<Theme[]> => {
      if (app.isPackaged)
        throw new Error("Themes are taken away in the app as it is worked on.")
      const theme = listThemes(THEMES).find((one) => one.id === String(id))
      // its file goes, which nothing in the app brings back: that is asked about first
      if (theme && win && !CAPTURE) {
        const { response } = await dialog.showMessageBox(win, {
          type: "warning",
          message: `Remove the theme “${theme.name}”?`,
          detail: `Its file, ${THEME_FOLDER}/${theme.id}.json, is deleted.`,
          buttons: ["Remove", "Cancel"],
          defaultId: 0,
          cancelId: 1,
        })
        if (response !== 0) return listThemes(THEMES)
      }
      removeTheme(THEMES, String(id))
      return listThemes(THEMES)
    }
  )
  // (only what is on the list is counted: the window cannot have anything else sent)
  ipcMain.on(CHANNEL.analyticsUsed, (_, feature: unknown) => {
    const which = FEATURES.find((one) => one === feature)
    if (which) analytics?.used(which)
  })

  ipcMain.handle(
    CHANNEL.updateGet,
    (): Update => updates?.get() ?? { state: "none" }
  )
  ipcMain.handle(CHANNEL.updateCheck, async () => {
    if (!updates) return null
    const through = await updates.look()
    analytics?.record("update checked", {
      found: updates.get().state !== "none",
      ...(!through && { failed: true }),
    })
    return through
  })
  ipcMain.handle(CHANNEL.updateDownload, () => {
    const found = updates?.get()
    if (found?.state === "available")
      analytics?.record("update fetched", { to: found.version })
    updates?.download()
  })
  ipcMain.handle(CHANNEL.updateRestart, async () => {
    // Starting again stops whatever is under way, an agent in the middle of a turn
    // with it: that is asked about first, and what it did is kept before it goes (the
    // window says it is restarting meanwhile). On the way out already, asked to quit
    // and agreed to, it goes as the new version rather than not at all. Each step is
    // written down, as a Restart that does nothing is otherwise known of by no one.
    updatesLog?.info(
      `Restart asked for${leaving ? ` (leaving: ${leaving})` : ""}`
    )
    if (leaving === "asked") return
    if (leaving === null && !(await mayLeave("Restart"))) {
      updatesLog?.info("Restart not agreed to")
      return
    }
    await updates?.restart(async () => {
      if (leaving === null) {
        leaving = "asked"
        try {
          await settle()
        } finally {
          leaving = "now"
        }
      }
      leaving = "now"
    })
  })

  ipcMain.on(CHANNEL.viewportResponse, (_, response: ViewportResponse) => {
    const request = waiting.get(response.id)
    if (!request) return
    waiting.delete(response.id)
    clearTimeout(request.timer)
    if (response.ok) request.resolve(response.data)
    else request.reject(new Error(response.error))
  })
}

// What goes wrong with nothing there to hear of it (a write that fails in a timer, a
// promise nobody waits on) is logged, and the app goes on. Left to itself Electron puts
// up a dialog for each, which something that goes wrong again and again, every few
// hundred milliseconds, would bury the window under; and it went on after them anyway.
process.on("uncaughtException", (error) => console.error("[uncaught]", error))
process.on("unhandledRejection", (reason) =>
  console.error("[unhandled]", reason)
)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("second-instance", (_, argv) => {
    // (a link, on Linux, starts the app again with it: this one is told instead)
    const link = argv.find((arg) => arg.startsWith(`${SCHEME}://`))
    if (link) return linked(link)
    // and so is an Enclose file it was opened with, from the file manager
    const files = handedPaths(argv.slice(1)).filter(isEncloseFile)
    if (files.length > 0 && opening) return void openHanded(files)
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })
  // (on a Mac, an Enclose file double-clicked or dropped on the app's icon: before the
  // app is ready too, where that is what started it)
  app.on("open-file", (event, file) => {
    event.preventDefault()
    if (opening) void openHanded([file])
    else filesWaiting.push(file)
  })
  // (on a Mac, before the app is ready too, where a link is what started it)
  app.on("open-url", (event, url) => {
    event.preventDefault()
    linked(url)
  })

  void app.whenReady().then(async () => {
    // Run from a checkout, the app in the Dock is Electron's own, and so is its icon:
    // it is given the app's mark on another colour, which tells it from the app that is
    // installed. An app made into a package has the icon in it, and macOS draws that one.
    if (!app.isPackaged) app.dock?.setIcon(path.join(ICONS, "icon-dev.png"))
    // A run that only takes a picture of itself, with its window hidden, is not in the
    // Dock at all: beside the app being worked on, it would be taken for that one.
    if (CAPTURE) app.dock?.hide()
    // What a Mac's About says is Electron's own too, down to the version, twice over.
    // (A version given here is shown just as it is given, so the word goes with it.)
    if (!app.isPackaged && process.platform === "darwin")
      app.setAboutPanelOptions({
        applicationName: SHOWN,
        applicationVersion: `Version ${app.getVersion()}`,
        version: "",
      })

    const data = app.getPath("userData")
    // What is set in an agent's environment is often a key: the system keeps those, where
    // it has somewhere to keep them, and the settings file holds only what it gives back.
    // (on Linux, with no keyring to keep them, Electron "keeps" them in a key anybody has:
    // that is no keeping at all)
    const sealing =
      safeStorage.isEncryptionAvailable() &&
      (process.platform !== "linux" ||
        safeStorage.getSelectedStorageBackend() !== "basic_text")
    const vault: Vault | null = sealing
      ? {
          seal: (text) => safeStorage.encryptString(text).toString("base64"),
          unseal: (sealed) =>
            safeStorage.decryptString(Buffer.from(sealed, "base64")),
        }
      : null
    secrets = new Secrets(path.join(data, "secrets.json"), vault)
    settings = new SettingsStore(
      path.join(data, "settings.json"),
      {
        // Documents is where a Mac keeps what its user makes; a run that keeps its state
        // elsewhere keeps its projects there too
        projectsFolder: ELSEWHERE
          ? path.join(ELSEWHERE, "Projects")
          : path.join(app.getPath("documents"), "Enclose"),
        lookOver: true,
        analytics: true,
        versions: true,
        versionsKeptDays: VERSIONS_KEPT_DAYS.initial,
      },
      vault
    )
    // (signed in to Enclose Cloud at its address before, it is the same account here)
    if (ACCOUNT_SERVER === ENCLOSE_SERVER)
      settings.moveServer(FORMER_SERVER, ENCLOSE_SERVER)
    // (what is in each project's folder is looked for once the window is opening)
    projects = new Projects(
      path.join(data, "projects.json"),
      broadcast,
      (id, root, board) => previews.written(id, root, board),
      // (each group's projects in a package of its own, where projects go)
      { later: true, where: () => settings.get().projectsFolder }
    )
    // (one thing at a time in a project's folder, whichever of these it is)
    const locks = new Locks()
    changes = new Changes(path.join(data, "changes"), locks)
    saving = new SaveFolder(path.join(data, "save-folder"), () =>
      app.getPath("downloads")
    )
    versions = new Versions(path.join(data, "versions"), locks)
    pictures = new Pictures(path.join(data, "pictures"))
    inspiration = new Inspiration({
      folderOf: (id) => projects.get(id)?.path ?? null,
      // (each picture is looked at by Claude Code, whichever agent the user talks to,
      // as a group of parts is named by it; and by Codex where Claude Code is not there.
      // Either is there to be asked once it is found)
      look: lookingWith(async () => {
        await providers.found
        const claude = providers.launch("claude")
        if (claude) return { by: "claude", launch: claude }
        const codex = providers.launch("codex")
        return codex ? { by: "codex", launch: codex } : null
      }),
      trash: (file) => shell.trashItem(file),
      onChange: (id, state) => send(CHANNEL.inspirationChanged, id, state),
    })
    let signedIn = false
    account = new Account({
      server: ACCOUNT_SERVER,
      saved: () => settings.account(ACCOUNT_SERVER),
      save: (kept) => settings.setAccount(ACCOUNT_SERVER, kept),
      signedInBefore: () => settings.signedInBefore(),
      signedIn: () => settings.setSignedIn(),
      // (a run checking the app, with nobody at it, says where it would go instead)
      open: (url) =>
        CAPTURE ? console.log(`[open] ${url}`) : void shell.openExternal(url),
      get: toEnclose,
      onChange: (state) => {
        send(CHANNEL.accountChanged, state)
        // (backed up by itself, once the account has backups; nothing, signed out)
        if (state.state !== "in") cloud?.signedOut()
        else if (state.backup?.at) cloud?.keepUp(true)
        // (what the account shares, asked once it is signed in to)
        if (state.state !== "in") {
          signedIn = false
          sharing?.signedOut()
        } else if (!signedIn) {
          signedIn = true
          void sharing?.refresh()
        }
      },
      // (from the browser, where the person signed in: the app is brought in front of it)
      focus: () => {
        const at = win
        if (!at) return
        if (at.isMinimized()) at.restore()
        app.focus({ steal: true })
        at.focus()
        // A desktop that keeps a window from coming forward by itself (GNOME on Wayland,
        // say): it asks to be looked at instead, its icon marked until it is.
        if (process.platform !== "darwin")
          setTimeout(() => {
            if (at.isDestroyed() || at.isFocused()) return
            at.flashFrame(true)
            at.once("focus", () => at.flashFrame(false))
          }, 300)
      },
      record: (event) => analytics?.record(event),
    })
    // The installed app is what the system opens enclose:// links with (as it was
    // packaged, and again here, for a Linux desktop that only goes by this): the way the
    // page hands a sign-in back where the app could not listen for it on this machine.
    // One run from a checkout is not: it would take the links from the app that is
    // installed.
    if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME)
    if (linkWaiting) {
      linked(linkWaiting)
      linkWaiting = null
    }
    cloud = new CloudBackup({
      server: ACCOUNT_SERVER,
      token: () => account?.token ?? null,
      storage: () =>
        account?.state.state === "in" ? account.state.storage : null,
      projects: () =>
        backed().map(({ id, name, path }) => ({ id, name, path })),
      git,
      get: toEnclose,
      onChange: (state) => send(CHANNEL.cloudChanged, state),
      done: () => void account?.refresh(),
      online: () => net.isOnline(),
      reveal: (file) => shell.showItemInFolder(file),
      makeFolder: (name) =>
        makeFolder(settings.get().projectsFolder, folderName(name, new Date())),
      // (what its build made was not backed up: it is made again, here)
      addProject: (dir, name, id) =>
        makeModel(projects.add(dir, { name }, null, id)),
      record: (event, properties) => analytics?.record(event, properties),
    })
    sharing = new Sharing({
      server: ACCOUNT_SERVER,
      token: () => account?.token ?? null,
      get: toEnclose,
      group: groupToShare,
      onChange: (state) => send(CHANNEL.sharesChanged, state),
      done: () => void account?.refresh(),
      record: (event, properties) => analytics?.record(event, properties),
    })
    if (account.state.state === "in" && !signedIn) {
      signedIn = true
      void sharing.refresh()
    }
    backups = new Backups({
      git,
      projects: backed,
      keep: (id) => projects.keep(id),
      fits: (dir) => versions.fits(dir),
      versioned: () => settings.get().versions,
      on: (id) => versions.on(id),
      hold: (id, work) => locks.hold(id, work),
    })
    threads = new Threads({
      secrets: (() => {
        const kept = firmwareSecrets(secrets, () => findPython())
        return {
          ...kept,
          send: async (...given: Parameters<typeof kept.send>) => {
            const said = await kept.send(...given)
            analytics?.record("firmware secrets sent")
            return said
          },
        }
      })(),
      dir: path.join(data, "threads"),
      projects,
      changes,
      turnTo,
      main: (id) => versions.main(id),
      versionsKept: () => settings.get().versions,
      cleared: (id, conversationId) => versions.toTell(id, conversationId),
      versioned: async (id) => {
        const project = projects.get(id)
        if (!project || !settings.get().versions) return "off"
        return (await versions.fits(project.path)) ? "yes" : "big"
      },
      launch: (id) => providers.launch(id),
      tools: toolServer,
      kit: KIT,
      scenes: SCENES,
      fileGuide: (id, given, replacing) => {
        const project = projects.get(id)
        if (!project?.manifest)
          throw new Error(
            "This project has no model built yet: there is nothing to write a guide to."
          )
        const parts = partsOf(project.manifest)
        const filed = fileGuide(
          project.path,
          given,
          parts.map((part) => part.id),
          replacing,
          Date.now(),
          new Map(parts.map((part) => [part.id, part.label]))
        )
        // its cover is in the view as soon as it is written, and not when the turn ends
        projects.refresh(id)
        broadcast()
        analytics?.record("assembly guide written", {
          steps: given.steps.length,
        })
        return filed
      },
      onRenamed: (from, to) => followFolder(from, to),
      // (what the commit says is what came of the turn, as a change log, where Claude
      // Code is there to write one; and what was asked, where it is not)
      onTurned: (projectId, conversationId, what, conversation, said) => {
        countFirmware(projectId)
        void backups.record(projectId, {
          what,
          conversation,
          conversationId,
          log: (files) =>
            changeLog(providers.launch("claude"), what, said, files),
        })
      },
      history: (projectId) => {
        const project = projects.get(projectId)
        if (!project?.kept || !isRepository(project.path)) return "off"
        return "local"
      },
      viewport: askViewport,
      inspiration: (projectId) => inspiration.digest(projectId),
      onItem: (projectId, conversationId, item) =>
        pace.put(projectId, conversationId, item),
      onVersion: (projectId, from, to, manner) => {
        // the window turns to it, where it was showing the one it was asked for in
        send(CHANNEL.versionsBegun, projectId, from, to)
        analytics?.record("version begun", mannerSaid(manner))
      },
      startProject: (fromId, copy, shown) => {
        const from = projects.get(fromId)
        if (!from) throw new Error("The project is not there any more.")
        const id = startProject(
          copy
            ? {
                path: from.path,
                name: from.name ?? path.basename(from.path),
                ownSettings: projects.goesByOwnSettings(fromId),
              }
            : null,
          "conversation",
          // a project begun from another is a part of the same thing, until moved
          projects.groupOf(fromId)
        )
        pictures.share(
          fromId,
          id,
          shown.map((picture) => picture.id)
        )
        return id
      },
      onHandedOver: (manner) =>
        analytics?.record("change handed over", mannerSaid(manner)),
      onProject: (from, to) => {
        // the window has it in the list before it is told to turn to it
        broadcast()
        send(CHANNEL.projectsStarted, from, to)
      },
      onSummary: () => {
        // a turn may have begun, or be over: the model is built as it is written meanwhile
        drafts.sync()
        broadcastSoon()
        // a turn may be over: the folder it was had in is free to be another's
        follow()
      },
      // (how long it took, how far it got and how much is on it: nothing of what the
      // board is or is called)
      onBoardMade: (projectId, made) => {
        // (one that was stopped is looked at no more, unless its conversation is at work)
        if (made.outcome === "stopped" && !threads?.working(projectId))
          previews.stop(projectId)
        analytics?.record("board made", {
          ...mannerSaid(made.manner),
          outcome: made.outcome,
          minutes: minutesOf(made.took),
          placing: minutesOf(made.steps.placing),
          connecting: minutesOf(made.steps.connecting),
          routing: minutesOf(made.steps.routing),
          checking: minutesOf(made.steps.checking),
          back: made.back,
          steps: made.did,
          builds: made.builds,
          rounds: made.tries.rounds,
          tries: made.tries.tries,
          trying: minutesOf(made.tries.took),
          routed: made.tries.routed,
          left: made.left,
          rough: made.rough,
          finished: made.finished,
          parts: made.made?.parts ?? null,
          nets: made.made?.nets ?? null,
          connections: made.made?.connections ?? null,
          vias: made.made?.vias ?? null,
          layers: made.made?.layers ?? null,
          artwork: made.made?.artwork ?? null,
        })
      },
      onSignedOut: (id) => providers.signedOut(id),
    })
    drafts = new Drafts({
      folder: path.join(data, "drafts"),
      ids: () => projects.ids(),
      project: (id) => projects.get(id),
      working: (id) => threads.working(id),
      mayBuild: (id, command) => threads.mayBuild(id, command),
      env: cleanEnv,
      onChange: broadcast,
    })
    // Models are built with a Python that has build123d: where the machine has none, the
    // app makes one of its own, as soon as it can look for one (see python.ts).
    python = new Python({
      dir: path.join(data, "python"),
      env: cleanEnv,
      locate,
      onChange: settingUp,
    })
    putFirstOnPath(() => python.bin())
    providers = new Providers({
      settings,
      look: {
        claude: lookAtClaude,
        codex: lookAtCodex,
        antigravity: lookAtAntigravity,
        grok: lookAtGrok,
        opencode: lookAtOpencode,
      },
      focus: () => {
        const at = win
        if (!at) return
        if (at.isMinimized()) at.restore()
        app.focus({ steal: true })
        at.focus()
      },
      onChange: () => {
        send(CHANNEL.providersChanged, providers.list())
        // with an agent found, a model can be looked over and what the cards say summed up
        broadcast()
      },
    })
    wire()
    void providers.found.then(() => python.ready())
    // a newer version of an agent comes out while the app is open, too
    setInterval(() => providers.lookForUpdates(), NEWER_EVERY_MS).unref()
    // what is kept of the versions is let go once it is old: a while after the app
    // opens, out of the way of it, and every few hours while it is open
    setTimeout(() => void tidyVersions(), 60_000).unref()
    setInterval(() => void tidyVersions(), TIDY_EVERY_MS).unref()

    // Run from a checkout, the app is being worked on and not used, and nothing of that
    // is counted: unless it is told where to send it, which is how this is tried out.
    // With DO_NOT_TRACK set, nothing is counted at all.
    const countTo = ANALYTICS_URL ?? (app.isPackaged ? INGEST : "")
    if (countTo && !CAPTURE && !DO_NOT_TRACK) {
      analytics = new Analytics({
        url: countTo,
        file: path.join(data, "analytics-id"),
        allowed: () => settings.get().analytics,
        about: {
          app_version: app.getVersion(),
          os: SYSTEMS[process.platform] ?? process.platform,
          os_version: process.getSystemVersion(),
          arch: process.arch,
          packaged: app.isPackaged,
        },
        post: async (url, body, signal) =>
          net.fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body,
            signal,
          }),
      })
      analytics.record("app opened")
    }

    // Run from a checkout, the app is whatever was last built there. It is the app made
    // into a package that has newer versions of itself to look for. On Linux only the
    // AppImage updates itself (its feed names nothing else): a deb, rpm or pacman install
    // is replaced by installing the newer one, so it looks for none, rather than offer
    // one it cannot fetch.
    if (
      app.isPackaged &&
      !CAPTURE &&
      (process.platform !== "linux" || process.env.APPIMAGE)
    ) {
      // (on Linux the AppImage's own updater, named: left to itself electron-updater would
      // take a deb's, rpm's or pacman's wherever the app carries their package-type file,
      // which an AppImage does not, but only for the order electron-builder makes them in)
      const updater =
        process.platform === "linux"
          ? new electronUpdater.AppImageUpdater()
          : electronUpdater.autoUpdater
      if (UPDATES_FROM)
        updater.setFeedURL({ provider: "generic", url: UPDATES_FROM })
      // (what it does, to a file: ~/Library/Logs/Enclose/updates.log on a Mac)
      updatesLog = logIn(path.join(app.getPath("logs"), "updates.log"))
      updater.logger = updatesLog
      updates = new Updates({
        updater,
        onChange: (update) => send(CHANNEL.updateChanged, update),
        log: updatesLog,
      })
      updates.start()
    }

    // The projects from before there were packages are brought into them first, before
    // anything reads their folders where they were: a backup to Enclose Cloud, which the
    // account starts once it is heard from.
    const ported = PORT && projects.toPort() > 0
    if (ported) await port()
    void account.refresh()

    const args = process.argv
      .slice(app.isPackaged ? 1 : 2)
      .filter((arg) => !arg.startsWith("-"))
    // (a link the app was started by, on Linux, is no project: it is the sign-in's)
    const isLink = (arg: string) => arg.startsWith(`${SCHEME}://`)
    for (const arg of args) if (isLink(arg)) linked(arg)
    const given = handedPaths(args.filter((arg) => !isLink(arg)))
    // (the projects there were before: one opened now has its model made as it is)
    const listed = projects.ids()
    let first: string | null = null
    // (Enclose files take a moment to unpack: they are opened once the window is)
    let handed: string[] = []
    try {
      const opened = open(given)
      first = opened.id
      handed = opened.enclosed
    } catch (error) {
      console.error("[open]", error)
    }
    // The window is opened before anything more is read: it loads meanwhile, and asks for
    // the projects once it has, which is answered when all this is done. (Opened to say
    // the projects were being brought into packages, it is loaded afresh.)
    if (ported && win && !win.isDestroyed()) {
      win.webContents.reload()
      if (first) showProject(first)
    } else createWindow(first)
    unreadable(
      projects.aside &&
        `The list of your projects could not be read, so it starts empty: add their folders again. The file was moved aside as it was, to ${projects.aside}.`,
      settings.aside &&
        `Your settings could not be read, so the defaults are in use. The file was moved aside as it was, to ${settings.aside}.`
    )
    projects.locateAll()
    // (a package to be called as its group is now, or a folder opened meanwhile)
    tidy()

    // Files that were still being made a model of when the app was last quit, or that
    // could not be: tried again, now that whatever was wanting may be there. Only in
    // folders of the app's own making: nobody else's build is run unasked, and nothing
    // made of an Enclose file is anybody's own.
    for (const id of listed) {
      const project = projects.get(id)
      if (
        project?.made &&
        !project.received &&
        project.build &&
        !project.manifest &&
        broughtIn(project.path)
      )
        makeModel(id)
    }

    opening = true
    const waiting = [...handed, ...filesWaiting.splice(0)]
    if (waiting.length > 0) void openHanded(waiting)
    for (const id of sharesWaiting.splice(0)) void addShared(id)

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(null)
    })
  })

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit()
  })
  // Quitting stops whatever is under way: that is asked about first, and each turn is
  // then stopped and seen to its end, what it did kept as a change that can be taken
  // back and committed, before the app goes. (Not for long: a turn that has not seen
  // to that in QUIT_WAIT_MS is left as it is.)
  app.on("before-quit", (event) => {
    // (a quit puts in an update that is ready, without starting the app again)
    updatesLog?.info(`Quit asked for${leaving ? ` (leaving: ${leaving})` : ""}`)
    if (leaving === "now") return letGo()
    event.preventDefault()
    if (leaving === "asked") return
    leaving = "asked"
    // (what goes wrong asking, or seeing to what is under way, does not keep the app
    // from going: left "asked", it could not be quit at all after)
    void mayLeave("Quit")
      .catch((error: unknown) => {
        console.error("[quit]", error)
        return true
      })
      .then(async (yes) => {
        if (!yes) {
          leaving = null
          return
        }
        await settle().catch((error: unknown) => console.error("[quit]", error))
        leaving = "now"
        app.quit()
      })
  })
}

/** How long quitting waits for what turns that were stopped for it leave to be kept, ms. */
const QUIT_WAIT_MS = 10_000
/**
 * How far the app is from being quit: asked, while the user is asked whether to, or the
 * turns stopped for it are seen to their end; now, once nothing is in the way of it.
 */
let leaving: "asked" | "now" | null = null

/** How many projects an agent is at work in, or a model is being made of. */
const busyCount = () =>
  projects
    ? projects
        .list(() => [])
        .filter(({ id }) => threads.working(id) || builds.has(id)).length
    : 0

/**
 * Whether the app may be quit, or started again (`as`): yes, where nothing is under
 * way; and where something is, as the user says, asked first.
 */
async function mayLeave(as: "Quit" | "Restart"): Promise<boolean> {
  const busy = busyCount()
  if (busy === 0 || CAPTURE) return true
  const asking = {
    type: "warning" as const,
    message: `${as} Enclose now?`,
    detail: `${
      busy === 1 ? "A project is" : `${busy} projects are`
    } still being worked on, and that will be stopped. What was done so far can still be undone.`,
    buttons: [as, "Cancel"],
    defaultId: 0,
    cancelId: 1,
  }
  const { response } =
    win && !win.isDestroyed()
      ? await dialog.showMessageBox(win, asking)
      : await dialog.showMessageBox(asking)
  return response === 0
}

/**
 * Stop what is under way, for the app to be quit: models being made, and turns and
 * boards, each seen to its end and its commit, for QUIT_WAIT_MS at most. (What is being
 * pushed is not waited for: it goes with the next push.)
 */
async function settle() {
  for (const stop of builds.values()) stop()
  if (!threads) return
  await Promise.race([
    threads.stopAll().then(() => backups?.committed()),
    new Promise((resolve) => setTimeout(resolve, QUIT_WAIT_MS)),
  ])
  // and the conversations written down, where they were being, or were to be soon (what
  // is left after that is written as the app goes)
  await Promise.race([
    threads.saved(),
    new Promise((resolve) => setTimeout(resolve, QUIT_WAIT_MS)),
  ])
}

/** Let go of everything, as the app goes. */
function letGo() {
  if (summing) clearTimeout(summing)
  for (const stop of builds.values()) stop()
  threads?.close()
  toolServer.close()
  guideServer.close()
  webPreview.close()
  projects?.close()
  previews.close()
  drafts?.close()
  updates?.close()
  analytics?.close()
  python?.close()
  stopPeers()
}
