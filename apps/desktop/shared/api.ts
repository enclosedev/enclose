// What the Electron side and the window say to each other. Both import this file, so a
// change here is checked on both ends.

import type { BoardCost, Building, StepsGone } from "./board-format"
import type { PartColours, PartMaterials } from "./colours-format"
import type { BenchEnd, BenchLine } from "./bench-format"
import type { PluggedBoard } from "./devices-format"
import type {
  Decision,
  FirmwareBuild,
  FirmwareConfig,
  FirmwareFlag,
  FirmwareRelease,
  FirmwareTests,
} from "./firmware-format"
import type { ProjectMap } from "./map-format"
import type { KeptSecret } from "./secrets-format"
import type {
  InspirationBoard,
  InspirationFrames,
  InspirationState,
} from "./inspiration-format"
import type { Defaults, Theme } from "./theme-format"

export type Vec3 = [number, number, number]

/**
 * idle: nothing running. working: Claude is on a turn. asking: waiting on you, for a yes
 * or a no, or for an answer to something it asked.
 */
export type ThreadStatus = "idle" | "working" | "asking"

/**
 * What an agent at work is at where nothing it says or does shows it. Thinking: since
 * when (ms), and about how many tokens it has thought, to the thousand below, where it
 * says (its words are kept from the app). Retrying: its maker's API did not answer, and
 * it is trying again, the how-manyth time of how many it will. Compacting: summing up
 * what was said so far, to make room in its context window, since when (ms).
 */
export type Doing =
  | { kind: "thinking"; since: number; tokens: number | null }
  | { kind: "retrying"; attempt: number; of: number }
  | { kind: "compacting"; since: number }

/**
 * How full a conversation's context window is, as its agent last said: the tokens it
 * takes up, of how many there is room for. Each agent sums what was said up on its own
 * as the window fills; it can be told to sooner (see COMPACT).
 */
export type ContextUse = { used: number; window: number }

/**
 * What is said in a conversation to have its agent sum up what was said so far, to make
 * room: each agent is told it in its own way. Anything after it is what the summary is
 * to keep, where the agent takes that.
 */
export const COMPACT = "/compact"

/** Whether a message is the asking for a conversation to be compacted. */
export const compacting = (text: string) => /^\/compact(\s|$)/.test(text.trim())

/**
 * How many tokens a conversation has room for: its agent's window, up to a million (as
 * much as any of them has).
 */
export const MOST_ROOM = 1_000_000
export const roomOf = (use: ContextUse) => Math.min(MOST_ROOM, use.window)

/**
 * How many tokens a conversation may take up before the app has it compacted, ahead of
 * the next message: most of its room, so that it is not left to the agent to do in the
 * middle of a turn, once the window is all but full.
 */
export const fullOf = (use: ContextUse) => Math.floor(roomOf(use) * 0.85)

/** One conversation about a project, in as much as a card in the sidebar has room for. */
export type ConversationSummary = {
  id: string
  /** what it goes by: the name it was given, or else the first thing said in it */
  title: string
  /** the name it was given, if it has been given one */
  name: string | null
  /**
   * Which version of the project it is: the how-manyth of the project's conversations
   * to have begun, from 1, those discarded counted too. Carrying on an earlier one
   * leaves it as it was.
   */
  version: number
  /**
   * It is the project's main version, where the project has more than one: the one made
   * so, or else the first to have begun. Its history is the main branch of the project's.
   */
  main: boolean
  /**
   * It was made the project's main version, and so is the one on the project's card,
   * however long ago it was carried on (see src/lib/conversations.ts).
   */
  onCard: boolean
  /** whose agent it is had with: the one it began with, and is carried on with */
  provider: ProviderId
  status: ThreadStatus
  /** when the current turn started (ms), while one is running */
  since: number | null
  /**
   * How long of the current turn the user was away for (ms): each wait on them, for an
   * answer or a yes, that went on for more than five minutes. It is not counted in how
   * long the turn is said to have taken.
   */
  away: number
  /**
   * What its agent is at just now, while it is on a turn and nothing shows it: null
   * while it is saying or doing something, and from an agent that does not tell.
   */
  doing: Doing | null
  /** how full its context window is, as its agent last said; null until one has */
  context: ContextUse | null
  /**
   * What the card says: what was asked, while Claude is at work on it, and otherwise the
   * last thing said by either. In one line, as it was said.
   */
  lastMessage: string | null
  /** the same in a few words, where it was too long for a card and has been summed up */
  gist: string | null
  /** the last thing in it is something having gone wrong: its last turn did not get through */
  failed: boolean
  /** when something was last said or done in it (ms) */
  updatedAt: number
  /**
   * when the user last sent a message in it (ms), one of their own and not one the app
   * sent for them: null if they have sent none
   */
  askedAt: number | null
  /**
   * What was said in it while it was being answered, in the order it was said: each
   * waits for the turn before it to be over. One left waiting by a turn that was stopped,
   * or did not get through, waits to be sent by hand.
   */
  queued: Said[]
  /**
   * The turn it is on ends in a new version of the project: the agent was asked for
   * one, and when the turn is over the app begins a conversation for it, which is then
   * the one carried on (see electron/versions.ts).
   */
  versioning: boolean
  /**
   * A circuit board being made in detail in the background, beside the conversation,
   * which it was asked for in: the board, when that began (ms), and the steps of making
   * it that it has gone through, the one it is at last (see `StepsGone`). Null while
   * none is.
   */
  job: {
    board: string
    name: string
    since: number
    steps: StepsGone
  } | null
  /**
   * The board last made in it in the background, as that went: being made, or over (as
   * a job item says it). Null in one no board has been made in.
   */
  lastJob: {
    id: string
    state: "working" | "done" | "stopped" | "failed"
  } | null
}

/**
 * How far the app has got with CAD files it was given to open, which it has to make a
 * model of before there is anything to show. python: nothing on this machine to read
 * them with. build: they were read, or tried, and no model came of it.
 */
export type BringingIn =
  | {
      state: "working"
      done: number
      total: number | null
      /** the app is making a Python to read the files with first, and is at this step */
      settingUp?: string
    }
  | { state: "failed"; why: "python" | "build"; detail: string }

/**
 * Something Claude did to a project's files in one turn, which can be taken back, or
 * has been and can be put back: what was asked for in that turn, when it was done (or,
 * of one taken back, when it was taken back), and how long the turn took, ms, where
 * that is known.
 */
export type Undoable = { what: string; at: number; took: number | null }

/**
 * What came of taking such a change back, or putting it back. busy: Claude is at work in
 * the project. board: a circuit board is being made in the background, which has the
 * project's files until it is done. changed: the files named have been written to
 * since, and are not written over.
 */
export type Undone =
  | { ok: true; what: string }
  | {
      ok: false
      /** failed: the files could not all be written, and are part of the way there */
      why: "nothing" | "busy" | "board" | "changed" | "failed"
      files: string[]
      /** what went wrong, where it failed */
      detail?: string
    }

/**
 * A project's folder became another of its conversations': whose it was, whose it is,
 * and whether its files were put as that one had left them (see electron/versions.ts).
 */
export type Turned = {
  from: string | null
  to: string
  restored: boolean
  /** the one turned to had its copy of the folder let go, for being left alone too long */
  cleared?: boolean
}

/** A folder on disk, and the conversations about it. */
export type Project = {
  id: string
  path: string
  name: string
  /**
   * Its folder is not where it was: on a drive that is not plugged in, say, or moved or
   * deleted. It stays on the list, with its conversations and all that was kept of it,
   * and is itself again once the folder is back; until then nothing can be done in it
   * but taking it off the list, and nothing else here says anything of its folder.
   */
  missing?: boolean
  /**
   * Hidden from the sidebar by the user (and from all else the window does), kept as it
   * is otherwise, and shown again from Settings, Account.
   */
  hidden?: true
  /** the model manifest found in the folder, relative to it; null if there is none yet */
  manifest: string | null
  /** set while files opened into it are being made a model of, or could not be */
  bringingIn: BringingIn | null
  /**
   * Files opened into a project come with whatever names and groups they had, which is
   * often none worth having. So once there is a model of them Claude looks it over: says
   * what the thing is, and names and groups its parts. wanted: it is yet to be asked to,
   * which is done the next time the model is on screen. underway: it is at it.
   */
  lookOver: "wanted" | "underway" | null
  /** goes up each time the manifest is rewritten, so the window knows to reload */
  revision: number
  /**
   * Whether it has a reference scene of its own, in its folder, for its model to be seen
   * in: null if not, and otherwise a number that goes up each time the scene is
   * rewritten, so the window knows to load it again.
   */
  reference: number | null
  /**
   * Whether it has tools of its own, in its folder, to work its model with (see
   * shared/tool-format.ts): null if not, and otherwise a number that goes up each time
   * one of them is written, so the window knows to load them again.
   */
  tools: number | null
  /**
   * Whether it has assembly guides, in its folder (see shared/assembly-format.ts): null
   * if not, and otherwise a number that goes up each time one of them is written, so the
   * window knows to read them again.
   */
  assembly: number | null
  /**
   * Whether it has circuit boards, in its folder (see shared/board-format.ts): null if
   * not, and otherwise a number that goes up each time one of them is written or built,
   * so the window knows to read them again.
   */
  boards: number | null
  /**
   * The colours and materials given its parts by hand, as its folder has them (see
   * shared/colours-format.ts), and a number that goes up each time they are found
   * changed there by something other than the window giving them: the window takes them
   * up then, and only then.
   */
  colours: { revision: number; parts: PartColours; materials: PartMaterials }
  /**
   * An assembly guide is being made for it, because the user asked for one from the
   * view: the turn Claude is on in it is that.
   */
  assembling: boolean
  /**
   * Its folder is being made another of its versions': the model on screen is still the
   * one it is turning from (see electron/versions.ts).
   */
  turning: boolean
  /** the latest thing Claude did to its files that can be taken back, and put back */
  undo: Undoable | null
  redo: Undoable | null
  /**
   * The conversations had about it, the latest first. One that is over is kept: only
   * taking the project off the list forgets them. At most one is running at a time.
   */
  conversations: ConversationSummary[]
  /**
   * The folder is one the user opened, with settings for Claude Code of its own
   * (.claude/settings.json, .claude/settings.local.json or .mcp.json), and the user is
   * yet to say whether to trust them: until they do, the agent goes by the user's alone.
   */
  settingsToTrust: boolean
  /**
   * The project came from an Enclose file, which may be anybody's, and the user is yet
   * to trust its code: until they do, nothing of it is built or run, and no agent works
   * in it.
   */
  codeToTrust: boolean
  /**
   * The group it is listed in, with the other projects that are parts of the same
   * thing: what that goes by (null for a new project's, until it is given a name, and
   * listed as New Project), whether the user pinned it to the top of the list, and when
   * it was made (ms). The list has the projects of a group one after another.
   */
  group: { id: string; name: string | null; pinned: boolean; addedAt: number }
}

/** What a group of projects with no name of its own yet is listed as. */
export const NEW_GROUP = "New Project"

/**
 * A whole object of the model, as the view picks one out: the parts of a group that are
 * one thing, a circuit board with all that is on it. What it goes by, and its parts by id.
 */
export type ObjectRef = { label: string; parts: string[] }

/** The part someone clicked, and where on it. Coordinates are the model's own, in mm. */
export type PartRef = {
  id: string
  label: string
  point: Vec3 | null
  normal: Vec3 | null
  /** which face of the part, counted in the order the model file lists them */
  face: number | null
  /**
   * The piece of the model it was picked out as, when it was not picked out for itself:
   * the parts of its group that are one object with it, a circuit board with all that is
   * on it. What the piece goes by, and its parts by id, this one among them; the rest of
   * this is then where on the piece was clicked.
   */
  piece?: ObjectRef
  /**
   * It is a part of a circuit board and not of the model: the board, by what it is known
   * by. Its id and label are then its name on the board (U1), and `point` is where on
   * it, in the board's own frame: its X and Y in mm, and up from the middle of the board.
   */
  board?: string
}

/** Something said of a part: a change wanted at the point of it that was clicked. */
export type PartNote = { part: PartRef; text: string }

/**
 * Words picked out of what was said in a conversation, and what the user says of them:
 * an answer to something that was asked there, or what they want made clear. Nothing
 * said, where the words are only pointed to, for the message to be about.
 */
export type Quote = {
  quote: string
  text: string
  /**
   * Where the words are from, where they are not the agent's: a run of a firmware's test
   * on the board, by the test's name ("Watch", "Cycle the LED").
   */
  bench?: string
}

/** What a run of a firmware's test begun is: going, or why not (see electron/bench.ts). */
export type BenchStarted =
  | { ok: true }
  | { ok: false; said: string }
  | {
      ok: false
      /**
       * a script not let run yet, or changed since: what it runs, as one line and word
       * by word, where, and what it is as it is now (its hash), for `allow`
       */
      ask: { command: string; words: string[]; folder: string; hash: string }
    }

/**
 * A picture put with a message: a photo, a sketch, a drawing. The app keeps a copy of
 * it, with the project's others, and shows it from there.
 */
export type Attached = {
  /** what the app keeps it as: its file's name, among the project's pictures */
  id: string
  /** what it was called where it came from: "image.png" */
  name: string
  /**
   * Where its file is on this computer, where it was dropped or pasted from one, or
   * picked: the agent is told, so that it can use the file itself (a drawing in vectors,
   * which it is shown only a picture of).
   */
  path?: string
  mimeType: string
  /** how big its file is, in bytes */
  bytes: number
  /**
   * Which of the message's pictures it is, counted from 1: what "[Image 1]" stands for
   * in what was written, where it was put there.
   */
  number: number
}

/**
 * Something Claude asks before it goes on, where a guess of its own would not do: the
 * question, and the answers it offers. Something else can always be said to it instead.
 */
export type Question = {
  question: string
  options: { label: string; detail: string }[]
  /** more than one of them can be chosen */
  several: boolean
}

/** Something the user said in a conversation. */
export type Said = Extract<ThreadItem, { kind: "user" }>

export type ThreadItem =
  | {
      kind: "user"
      id: string
      at: number
      text: string
      /** the part a message was about, when a message could be about only one */
      part: PartRef | null
      /** what was said of parts of the model, sent along with the message */
      notes?: PartNote[]
      /** what was said of words picked out of the conversation, sent along with it too */
      quotes?: Quote[]
      /**
       * The whole objects called on from the view for the message, which is about them:
       * each as one thing, and not as the parts it is made of.
       */
      objects?: ObjectRef[]
      /**
       * The message is about the reference scene the model was shown in, and not about
       * the model: this is what the scene goes by.
       */
      reference?: string
      /**
       * The message was written with one of the project's circuit boards on screen, in
       * PCB mode, and is about that board: this is what the board is called.
       */
      board?: string
      pictures?: Attached[]
      /**
       * Not said by the user: asked by the app itself of files just opened, that Claude
       * look their model over.
       */
      lookOver?: true
      /** Asked from the view, and not written: that an assembly guide be made. */
      assembly?: true
      /**
       * Not written by the user: what they asked for in another conversation, as the
       * agent summed it up there, for this one to begin with as a new version of the
       * project.
       */
      version?: true
      /**
       * Not written by the user: what they asked for in a conversation about another
       * project, the one called this, as the agent summed it up there, for this project
       * to begin with.
       */
      madeFrom?: string
      /**
       * Not written by the user: a change the agent at work on another project of the
       * group, the one called this, handed over to be made here
       */
      handedFrom?: string
      /**
       * Not written by the user: asked by the app itself once the board called this was
       * made in detail, that the model be changed for it as its agent said it needs
       */
      fitting?: string
    }
  | {
      kind: "assistant"
      id: string
      at: number
      text: string
      streaming: boolean
    }
  | {
      kind: "tool"
      id: string
      at: number
      name: string
      detail: string
      state: "running" | "done" | "failed"
      /**
       * The tokens the agent wrote in the reply that asked for this, its thinking with
       * them: on the last step a reply asked for, and only where the agent says.
       */
      tokens?: number
    }
  | {
      kind: "permission"
      id: string
      at: number
      title: string
      detail: string
      canAlways: boolean
      state: "pending" | "allowed" | "denied"
    }
  | {
      kind: "question"
      id: string
      at: number
      questions: Question[]
      state: "pending" | "answered" | "skipped"
      /** what was said to each, in their order: nothing where it was left to Claude */
      answers: string[]
    }
  | {
      /**
       * A secret a firmware reads (a Wi-Fi password, a key), asked for by the agent: the
       * user puts it in a box of its own, and the app keeps it (electron/secrets.ts).
       * What they put in reaches neither the agent nor this.
       */
      kind: "secret"
      id: string
      at: number
      firmware: string
      /** what the code reads it by: WIFI_PASSWORD */
      name: string
      /** what it is, in the agent's words: "The password of the Wi-Fi it joins" */
      about: string
      /** the board it is for alone, as the user knows it; null: every board of the firmware */
      board: string | null
      /** the files of the firmware's code that read it, as it was asked for: where it goes */
      readBy?: string[]
      state: "pending" | "kept" | "skipped"
    }
  | {
      kind: "notice"
      id: string
      at: number
      tone: "error" | "info"
      text: string
    }
  | {
      /**
       * A circuit board made in detail in the background, beside the conversation,
       * which goes on meanwhile: all of it in one card, which grows as it is made.
       */
      kind: "job"
      id: string
      at: number
      /** the board, by what it is known by, and what it is called */
      board: string
      name: string
      /** being made; or over: made, stopped, or gone wrong */
      state: "working" | "done" | "stopped" | "failed"
      /** what was done and said in making it, in order: what was said last is what came of it */
      items: ThreadItem[]
      /** when it was over (ms); null while it is being made */
      ended: number | null
    }

/**
 * Whose agent answers. Each is its maker's own command-line agent, installed on this
 * machine and signed in there: the app runs it, and has no login of its own for any.
 */
export type ProviderId =
  "claude" | "codex" | "antigravity" | "grok" | "opencode"
export const PROVIDERS: readonly ProviderId[] = [
  "claude",
  "codex",
  "antigravity",
  "grok",
  "opencode",
]

/**
 * What an agent may do without asking. supervised: nothing that changes a file or runs a
 * command. edits: change the project's files, and ask before anything else. auto: the
 * agent judges what is routine and asks about the rest. full: anything.
 */
export type Access = "supervised" | "edits" | "auto" | "full"
export const ACCESSES: readonly Access[] = [
  "supervised",
  "edits",
  "auto",
  "full",
]

/** How hard a model is told to think before it answers. */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max"
export const EFFORTS: readonly Effort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]

/**
 * A group of parts made by hand, as Claude is asked what to call it: what the thing
 * modelled is called, if anything; what each part in the group goes by, and the group
 * it was in before (null if none); and what the model's other groups are called.
 */
export type GroupAsked = {
  title: string | null
  parts: { label: string; from: string | null }[]
  others: string[]
}

/** A model one of the agents offers. */
export type ModelChoice = {
  /** what the agent knows it by, or null for whichever model it is set to run */
  id: string | null
  /** as the agent lists it: "Opus 5.5", "Default (recommended)" */
  name: string
  /** the model it is, said shortly: the same, but for the default, the model that is */
  short: string
  detail: string
  /** how hard it can be told to think; none if that is not to be chosen */
  efforts: Effort[]
}

/** Something of Claude Code's that a message can call on by name: a command, or a skill. */
export type Command = {
  name: string
  detail: string
  /** what it takes after its name, as Claude Code words it: "<file>". Empty for nothing. */
  hint: string
}

/** What the Claude Code on this machine can be called on for, in a project's folder. */
export type Commands = {
  /** asked for with / at the start of a message: its own, the user's, a plugin's */
  commands: Command[]
  /** asked for with $ anywhere in one */
  skills: Command[]
}

/**
 * How a message is to be answered: by whose agent, with which model, thinking how hard,
 * asking how much.
 */
/**
 * A Blender file of a project's model, being made by an agent in a session of its own,
 * apart from the project's conversations, as the Download menu's Blender asks: what it
 * has done and said, and how it went. Once it is done, the file is where the user picked.
 */
export type BlendMaking = {
  projectId: string
  /** where it goes, as the user picked it */
  at: string
  since: number
  state: "working" | "done" | "stopped" | "failed"
  /** what was done and said in making it, in order */
  items: ThreadItem[]
  /** when it was over (ms); null while it is being made */
  ended: number | null
}

export type Manner = {
  provider: ProviderId
  /** null: the model the agent is set to run */
  model: string | null
  /** null: as hard as the agent is set to have that model think */
  effort: Effort | null
  access: Access
}

export type PermissionAnswer = "allow" | "always" | "deny"

/** A picture of the model, and what it is a picture of. */
export type Picture = { caption: string; data: string; mimeType: string }

/**
 * A model as it is put before Claude to be looked over: pictures of it, and its parts
 * as the view has them, with the size of each (mm, along x, y and z) and where its
 * middle is.
 */
export type Seen = {
  pictures: Picture[]
  parts: {
    id: string
    label: string
    group: string
    size: Vec3
    middle: Vec3
    color: string | null
  }[]
}

/** Something set in an agent's environment when it is started: a key, an address. */
export type EnvVar = { name: string; value: string }

/** What the user has chosen about one of the agents. */
export type ProviderSettings = {
  /** whether it is offered where a message is written */
  enabled: boolean
  /** what to run: a name looked for on the PATH, or a path. Empty for its usual name. */
  binary: string
  /** where it keeps its settings and its sign-in. Empty for where it keeps them itself. */
  home: string
  /** more to start it with, as it would be typed after its name */
  args: string
  env: EnvVar[]
  /** models of its own that are left out where one is chosen, as it knows them */
  hidden: string[]
  /** models that come first there */
  favorites: string[]
  /** models it did not list but can be told to run, as it knows them */
  custom: string[]
}

/** How one of the agents stands on this machine. */
export type ProviderStatus = {
  /** what would be run: where it was found, or null if it was not */
  path: string | null
  version: string | null
  /** whether an account is signed in to it; null where it has not said */
  signedIn: boolean | null
  /** the account, as far as it says: a plan, an address */
  account: string | null
  /** what went wrong in looking at it, in a line; null if nothing did */
  trouble: string | null
  /** when it was last looked at (ms) */
  checkedAt: number
}

/** One of the agents: what is chosen about it, how it stands, and what it offers. */
export type Provider = {
  id: ProviderId
  settings: ProviderSettings
  /** null until it has been looked for */
  status: ProviderStatus | null
  /** it is being looked at now: what is said of it here may be about to change */
  checking: boolean
  /**
   * Every model it offers, the hidden among them. None until it has said, and none of
   * one that is switched off, which is not asked.
   */
  models: ModelChoice[]
  /**
   * A newer version of it than the one installed, for one in use, and what the app runs
   * to put it in, as that would be typed. Null where there is none, or none it can.
   */
  update: { version: string; command: string } | null
  updating: boolean
  /**
   * What the app runs to install it, where it is not installed and the app can run its
   * makers' installer directly. Null where it is installed, or none is available here.
   */
  install: { command: string } | null
  installing: boolean
  /** Whether the app can start signing in to it directly in a browser. */
  canSignIn: boolean
  /**
   * Signing in is under way: the sign-in page URL once the CLI prints it, or null while
   * it is opening the browser. Null when no sign-in is under way.
   */
  signingIn: { url: string | null } | null
}

/**
 * What came of updating one. updated: it is the newer version now. same: it is the one
 * it was. failed: the update did not go through. broken: it went through, and what was
 * put in does not answer. `version` is the one installed after.
 */
export type ProviderUpdated = {
  outcome: "updated" | "same" | "failed" | "broken"
  version: string | null
}

/**
 * What came of installing one. installed: it is on the machine now. missing: the
 * installer exited without error, but the command still could not be found. failed: the
 * installer did not go through.
 */
export type ProviderInstalled = {
  outcome: "installed" | "missing" | "failed"
  version: string | null
  /** the last line of what went wrong, where it failed */
  detail?: string
}

/**
 * What came of signing in to one. signed-in: an account is signed in now. cancelled:
 * stopped by the user. failed: the sign-in did not go through or timed out.
 */
export type ProviderSignedIn = {
  outcome: "signed-in" | "cancelled" | "failed"
  /** what went wrong, where it failed */
  detail?: string
}

export type ModelSource = {
  /** the manifest, parsed but not yet checked */
  manifest: unknown
  /** prefix for every file the manifest names */
  baseUrl: string
}

/**
 * A reference scene, as the window is handed it: things of a known real size for a
 * model to be seen beside, so that how big the model is can be told. It is one of the
 * app's own, known by its name ("table"), or the one the project has in its folder.
 */
export type ReferenceSource = {
  id: string
  /** the project's own, and not one of the app's */
  own: boolean
  /** the scene's manifest, parsed but not yet checked */
  manifest: unknown
  /** prefix for every file the manifest names */
  baseUrl: string
}

/**
 * One of a project's assembly guides, in as much as its cover says: how the thing is put
 * together, a step at a time (see shared/assembly-format.ts).
 */
export type GuideSummary = {
  /** what it is known by: what its file is called, without the ending */
  id: string
  /** what it is a guide to putting together: the thing, or the part of it */
  title: string
  /** which writing of the guide to that it is, counted from 1 */
  version: number
  /** when it was written (ms) */
  made: number
  steps: number
  /** the parts it shows, by id: those there to begin with, and those its steps put on */
  parts: string[]
  /**
   * How the thing is drawn on its cover: where it is drawn from, as the way from the
   * model to the eye (null for its front right corner, from above), and the parts the
   * cover is filled with, by id (none for all of the thing).
   */
  cover: { view: Vec3 | null; parts: string[] }
  /** why it cannot be opened, in a line: its file does not read as a guide. Null of one that can */
  trouble: string | null
}

/**
 * One of a project's circuit boards, as the list of them has it (see
 * shared/board-format.ts).
 */
/**
 * A part as JLCPCB lists it, by its number ("C25804"): what it is, how many it has, and
 * what one costs, in US dollars, bought singly.
 */
export type JlcpcbPart = {
  number: string
  /** its maker's number */
  maker: string | null
  package: string | null
  description: string | null
  stock: number | null
  price: number | null
  /** a basic part, which JLCPCB assembles at no extra cost, and not an extended one */
  basic: boolean
}

/**
 * One of a project's firmware, as the list of them has it (see shared/firmware-format.ts
 * and electron/firmware.ts): what it is, how its last build and tests came out, the
 * changes its board needs for the user to decide, and the versions released.
 */
export type FirmwareSummary = {
  /** what its folder in firmware/ is called */
  name: string
  /** the version last released: 0.0.0 before the first */
  version: string
  /**
   * what its code is as it is now: a release's version, or a draft of the next
   * ("1.0.1-dev+3f2a9c1b", see `codeVersion`); null where its settings do not read
   */
  now: string | null
  board: FirmwareConfig["board"]
  imported: FirmwareConfig["imported"]
  build: FirmwareBuild | null
  tests: FirmwareTests | null
  flags: FirmwareFlag[]
  /** oldest first */
  releases: FirmwareRelease[]
  /** what was last written to a board, where anything was */
  flashed: { at: string; ok: boolean; port: string; version: string } | null
  /**
   * each time it was written to a board and went through, oldest first: the last few.
   * With the port the board was on, and the board it was, where that can be told from
   * another like it by its USB serial number (see `usbKey` in shared/devices-format.ts):
   * null where it cannot.
   */
  flashes: { at: string; version: string; port: string; usb: string | null }[]
  /**
   * when it was last worked on (ms): a file of its code or its tests written, or the
   * app's script at it (what it logs as it builds); null where there is nothing of it
   */
  touched: number | null
  /** why its firmware.json does not read, where it does not */
  trouble: string | null
}

export type BoardSummary = {
  /** what it is known by: what its file is called, without the ending */
  id: string
  name: string
  /** whether it is a board to be made: false of one only roughed out so far */
  finished: boolean
  /** which revision of it this is (A, B), as its own file says: null where it says none */
  revision: string | null
  /**
   * When it was last built (ms), which its built files are loaded again by: null while
   * there is nothing built of it to show
   */
  built: number | null
  /** how big it is, mm across and from top to bottom: null while that is not known */
  size: [number, number] | null
  /**
   * how many layers of copper it has, as it was last built or looked at quickly (2,
   * 4, up to 8): 2 while that is not known
   */
  layers: number
  /** whether it has been built in 3D as well, to be shown so */
  model: boolean
  /** whether there is a STEP file of it, and the files a board house makes it from */
  step: boolean
  gerbers: boolean
  /**
   * whether its file was written after it was last built: what was built of it, the
   * Gerbers too, is of the board as it was before
   */
  outdated: boolean
  /**
   * the parts that the BOM in its Gerbers lists with no JLCPCB part number (U1, L1), as
   * it was last built: JLCPCB cannot assemble those from it
   */
  unsourced: string[]
  /** how far it has got, while it is being built; null while it is not */
  building: Building | null
  /**
   * When a quick look at it was last made (ms), unrouted, as its file was being written:
   * null where there is none newer than what was last built of it
   */
  preview: number | null
  /** why what says what it is did not read, in a line: null where it did, or there is none */
  trouble: string | null
  /**
   * What it costs to have made, as last reckoned (see kit/board-cost.mjs): null where it
   * has not been. Of the board as it was built then: see its `of`
   */
  cost: BoardCost | null
}

/**
 * How the view draws a model's parts, where that is more than its manifest says: what
 * the user has done to it by hand in the app. A guide's page is told, to draw them so.
 */
export type Looks = {
  /** the colour the user gave a part, by part: one of the app's, by name */
  colours: Record<string, string>
}

/** What a project's own reference scene is known by, among the app's. */
export const OWN_SCENE = "own"

/**
 * One of a project's own tools, as the window is handed it: what it is known by, which
 * is what its file is called without the ending ("clock"), the file, and what is
 * written in it.
 */
export type ToolSource = { id: string; file: string; source: string }

/** A part of the model as a tool on a web page is told of it: where it is as built, in mm. */
export type WebPart = {
  id: string
  label: string
  group: string
  min: Vec3
  max: Vec3
}

/** What the whole model is saved for the web with, besides its GLB (see electron/web-export.ts). */
export type WebPage = {
  /** what the page is called */
  title: string
  parts: WebPart[]
  /** the palette's colours, in the light look, as a tool gives a part one */
  palette: Record<string, string>
  /** the version of three.js the page has from the web: the app's own */
  three: string
}

/** A model, or some of its parts, saved for the web. */
export type WebSave = {
  /** what its files are called, without what they are: "clock" */
  name: string
  glb: ArrayBuffer
  /** of the whole model: a script of its tools and a page go with it */
  page: WebPage | null
  /** what is opened once it is saved: the folder, or the page in a browser */
  open: "folder" | "page"
}

/**
 * Something an agent has a project's tool do, as a hand would: set one of its controls
 * to a value, or press one of a row of buttons.
 */
export type ToolUse = {
  tool: string
  control: string
  value?: number | boolean | string | [number, number]
  press?: string
}

/** What can be asked of the window about its viewport. */
export type ViewportAsked =
  | { kind: "screenshot" | "selection" | "parts" | "tools" }
  | { kind: "tool"; use: ToolUse }
  /** the parts an agent says it is at work on, by id: none, to say it is at none */
  | { kind: "working"; parts: string[] }

export type ViewportRequest = { id: number; projectId: string } & ViewportAsked

export type ViewportResponse =
  | { id: number; ok: true; data: unknown }
  | { id: number; ok: false; error: string }

/** What the user has chosen for the app as a whole. */
export type Settings = {
  /** where a new project's folder is made when the user does not give one */
  projectsFolder: string
  /** whether Claude looks over the model of CAD files as they are opened */
  lookOver: boolean
  /**
   * whether the app sends a count of how it is used: which of its features, and nothing
   * of a project or a message (electron/analytics.ts)
   */
  analytics: boolean
  /**
   * whether each conversation has the project its own way: the folder put as a
   * conversation left it when that one is turned to (electron/versions.ts). Without,
   * a project is the one version of it, whichever conversation is had about it.
   */
  versions: boolean
  /**
   * How many days a version is kept as it was left, and what its agent did can be taken
   * back: a version left alone longer has its copy of the folder let go, and carries on
   * from the folder as it then is; and a turn older than that can no longer be taken
   * back (electron/versions.ts, electron/changes.ts). The main version's copy is kept.
   */
  versionsKeptDays: number
}

/** How many days versions can be kept for, and how many to begin with. */
export const VERSIONS_KEPT_DAYS = { min: 1, max: 90, initial: 3 }

/**
 * What the window tells the app was put to use, for that count: the things the view can
 * be put into, and in PCB mode how a board is looked at (its technical view, its
 * schematic, a layer of its copper under the top, and the hand it is shown on in 3D);
 * the Render look, a material given to a part by hand, the sidebar listing projects by
 * when they were made or in the user's own order, a project that is not on screen drawn
 * off screen for an agent to see, and the app and its agents updated together ("Update
 * all").
 * The rest of what is counted happens in the app's own process.
 */
export const FEATURES = [
  "section",
  "explode",
  "only",
  "hidden",
  "blueprint",
  "assembly",
  "reference",
  "tools",
  "board",
  "inspiration",
  "map",
  "technical",
  "schematic",
  "layers",
  "hand",
  "render",
  "material",
  "silent",
  "made-order",
  "own-order",
  "elsewhere",
  "update-all",
  "kept-model",
  "loaded-ahead",
  "kept-off",
  "recalled",
] as const
export type Feature = (typeof FEATURES)[number]

/**
 * The Enclose account the app is signed in to (electron/account.ts). out: none, with
 * what went wrong the last time, where something did. signing-in: the sign-in page is
 * open in the browser, at `url`, and the app waits to be handed back what it signs in
 * with (by an enclose:// link, or pasted). in: signed in, with how much the account
 * keeps of the most it may, once the server has said (null until then), and what went
 * wrong asking it, where something did. `server` is where the account is kept, where
 * that is not Enclose's own (a server run from a checkout): null where it is. `fresh`:
 * this computer has never been signed in on (and Account is new to it, in the settings).
 */
export type AccountState =
  | {
      state: "out"
      trouble: string | null
      server: string | null
      fresh: boolean
    }
  | { state: "signing-in"; url: string; server: string | null; fresh: boolean }
  | {
      state: "in"
      email: string
      name: string
      storage: { used: number; limit: number } | null
      /** its projects on Enclose Cloud: how many, and when last backed up (ms) */
      backup: { projects: number; at: number | null } | null
      trouble: string | null
      server: string | null
    }

/** So many of something done, of so many. */
export type Progress = { done: number; total: number }

/** A file left out of backing up for being too big: of which project, where, how big. */
export type TooBig = { project: string; path: string; size: number }

/**
 * Backing the projects up on Enclose Cloud (electron/cloud.ts). idle: nothing under
 * way; the files the last time left out for being too big. preparing: the projects'
 * files being looked at (so many so far). uploading: the files the server has not got,
 * being sent, so many of them and so many bytes. waiting: the server out of reach (the
 * machine `offline`, or else the server not answering), tried again by itself in a
 * while, from where it was. failed: what went wrong. full: the account has no room for
 * what there is to send (`needed` more bytes, with `used` of `limit` kept). downloading:
 * a project being brought back from Enclose Cloud, so many of its files and bytes.
 */
export type CloudState =
  | { state: "idle"; tooBig: TooBig[] }
  | { state: "preparing"; files: number }
  | { state: "uploading"; files: Progress; bytes: Progress }
  | { state: "waiting"; files: Progress; bytes: Progress; offline: boolean }
  | { state: "failed"; trouble: string }
  | { state: "full"; needed: number; used: number; limit: number }
  | { state: "downloading"; project: string; files: Progress; bytes: Progress }

/** A group shared on Enclose Cloud: its page, and when it was last published (ms). */
export type Share = {
  id: string
  url: string
  at: number
  /** taken down, after a report: its page says so, and it can't be shared again */
  takenDown: boolean
}

/**
 * Sharing groups of projects on Enclose Cloud (electron/share.ts): each group shared
 * from the account signed in to, by the group's id; the one being shared, and how far
 * along (its Enclose file being packed, its files sent, then the share said); and what
 * went wrong sharing one, the last time.
 */
export type SharesState = {
  shares: Record<string, Share>
  working: {
    group: string
    stage: "packing" | "uploading" | "publishing"
    bytes: Progress
  } | null
  failed: { group: string; trouble: string } | null
}

/**
 * A project, as it is chosen to be backed up or not: on Enclose Cloud (`bytes`, as last
 * backed up; null where it is not), on this computer (`here`), and backed up from here
 * (`on`: not taken off Enclose Cloud).
 */
export type CloudProject = {
  id: string
  name: string
  bytes: number | null
  here: boolean
}

/**
 * Where the app is with a newer version of itself. There is none that it knows of; or
 * there is one to be had, which is fetched when it is asked for; or it is on its way,
 * with this much of it here (0 to 1); or it is here, and is what the app is once it has
 * been started again, which it is about to be when that has been asked for.
 */
export type Update =
  | { state: "none" }
  | {
      state: "available"
      version: string
      /** it was asked for and did not come: it can be asked for again */
      failed: boolean
    }
  | { state: "downloading"; version: string; fraction: number }
  | { state: "ready" | "restarting"; version: string }

/**
 * How far the app is with bringing the projects from before there were packages into
 * them, as it opens: how many of their folders are in, of how many.
 */
export type Porting = { done: number; total: number }

export type CadApi = {
  platform: string
  /**
   * The projects from before there were packages, being brought into them as the app
   * opens: the window says so, and nothing else, until it is done.
   */
  porting: {
    /** How far it is, or null where nothing is being brought in. */
    state(): Promise<Porting | null>
    /** Hear how far it is; null once it is done. */
    onChange(listener: (porting: Porting | null) => void): () => void
  }
  changes: {
    /** Take back what the latest turn did to a project's files. */
    undo(projectId: string): Promise<Undone>
    /** Put back what was last taken back. */
    redo(projectId: string): Promise<Undone>
  }
  versions: {
    /**
     * Say which of a project's conversations is shown: its folder is put as that one
     * has it, once nothing is at work there.
     */
    show(projectId: string, conversationId: string): void
    /** A project's folder became another conversation's. */
    onTurned(listener: (projectId: string, turned: Turned) => void): () => void
    /**
     * The agent began a new version of a project, as it was asked to in one of the
     * project's conversations (`from`): the conversation begun for it is `to`.
     */
    onBegun(
      listener: (projectId: string, from: string, to: string) => void
    ): () => void
  }
  projects: {
    list(): Promise<Project[]>
    /**
     * Opens the picker, for CAD files and folders alike, or for the one kind where a
     * system's picker cannot offer both. Resolves to the project that came of it (the
     * last, if several did), or to null if none did.
     */
    add(kind?: "file" | "folder"): Promise<Project | null>
    /** open what the user dropped on the window: folders, CAD files, or both */
    open(paths: string[]): Promise<Project | null>
    /**
     * Make a folder where new projects go, under a stand-in name, and add it: to a group
     * already listed, or to a new one of its own, called New Project until it has a name.
     */
    create(group?: string): Promise<Project>
    /**
     * Make a project of one of the app's examples (shared/examples.ts), where new
     * projects go, and add it: the example is fetched first, unless the app has it.
     */
    example(id: string): Promise<Project | null>
    /** how many bytes of an example being fetched have come, as they come */
    onExampleProgress(
      listener: (id: string, received: number) => void
    ): () => void
    /** where on disk something dropped on the window is */
    pathOf(file: File): string
    /**
     * Call the project something else. It is the project that is renamed, in the app:
     * its folder is left as it is called.
     */
    rename(id: string, name: string): Promise<void>
    /**
     * Pin a group of projects to the top of the list, over those pinned before it, or let
     * it go back to its place among the rest.
     */
    pin(group: string, pinned: boolean): Promise<void>
    /** Call a group of projects something else. */
    renameGroup(group: string, name: string): Promise<void>
    /**
     * Hide projects from the sidebar, or show them there again (`hidden` false): kept as
     * they are otherwise (see Project["hidden"]).
     */
    hide(ids: string[], hidden?: boolean): Promise<void>
    /** Hide all of a group's projects from the sidebar at once. */
    hideGroup(group: string): Promise<void>
    /**
     * Delete projects for good (one, or a group's), on this computer or on Enclose Cloud
     * alone: their folders to the Trash, all the app kept of them, their backups, and
     * them from their group's share page (taken down where none is left). Asked about by
     * the window first, not here. What went wrong, where something did.
     */
    delete(ids: string[]): Promise<string | null>
    /** Show a project's folder in the folder it is in (Finder, on a Mac). */
    showInFolder(id: string): Promise<void>
    /** Put a project in another group, or in a new one of its own (null). */
    move(id: string, group: string | null): Promise<void>
    /**
     * Say, once, whether the agent goes by the settings the project's folder has of its
     * own (see Project.settingsToTrust).
     */
    trustSettings(id: string, trusted: boolean): Promise<void>
    /**
     * Ask where a project's folder is now, where it was not found: the project goes on
     * from the folder chosen. What went wrong, where something did.
     */
    locate(id: string): Promise<string | null>
    reveal(id: string): Promise<void>
    /**
     * Trust the code of a project that came from an Enclose file (and of those that came
     * with it): at once ("now"), or once the user says yes to it ("ask"). Whether it is
     * trusted.
     */
    trustCode(id: string, how: "now" | "ask"): Promise<boolean>
    onChange(listener: (projects: Project[]) => void): () => void
    /**
     * Turn to this project: one made of what was handed to the app from outside it (an
     * Enclose file, double-clicked). The list has it already.
     */
    onShow(listener: (id: string) => void): () => void
    /**
     * The agent started a new project, as it was asked to in a conversation about another
     * (`from`): the conversation begun in it is `to`. The list has it already.
     */
    onStarted(
      listener: (
        from: { projectId: string; conversationId: string },
        to: { projectId: string; conversationId: string }
      ) => void
    ): () => void
  }
  model: {
    read(projectId: string): Promise<ModelSource | null>
    /**
     * save one of the model's files somewhere the user picks: where it went, or null
     * where it was not saved (as for each save here that gives a path)
     */
    saveCopy(
      projectId: string,
      file: string,
      name: string
    ): Promise<string | null>
    /**
     * what a group of parts the user has just made by hand might be called: Claude's
     * answer, or null if there is none to be had
     */
    nameGroup(projectId: string, group: GroupAsked): Promise<string | null>
    /**
     * save several of its files together: in a new folder, called `folder`, made in a
     * folder the user picks
     */
    saveCopies(
      projectId: string,
      files: { file: string; name: string }[],
      folder: string
    ): Promise<string | null>
    /**
     * save several of its files together as one zip archive, somewhere the user picks:
     * `name` is what the archive is called unless they call it something else
     */
    saveArchive(
      projectId: string,
      files: { file: string; name: string }[],
      name: string
    ): Promise<string | null>
    /**
     * save parts of the model as meshes, STL or OBJ, made of what the view draws: each
     * set of parts given is one file, called `name` (one STL keeps no parts apart; an
     * OBJ has each as an object). One set is saved where the user picks (`called` is
     * what it goes by unless they say otherwise); several go in a new folder called
     * `called`, or in one zip archive called that
     */
    saveMeshes(
      projectId: string,
      format: "stl" | "obj",
      sets: { name: string; parts: string[] }[],
      how: "file" | "folder" | "zip",
      called: string
    ): Promise<string | null>
    /**
     * save the model for a web page, a GLB the window has made of it (see
     * viewport/web.ts), into the project's own web folder as `name`.glb, over one of
     * that name there already: where a page has it, it has it from there. With `page`,
     * the whole model's, and with it a script of the project's tools and a page that
     * shows it (electron/web-export.ts). Then the folder is shown with the GLB in it, or
     * the page opened in a browser. What the GLB was saved as, from the top of the
     * project's folder ("web/clock.glb"); null where it could not be saved
     */
    saveWeb(projectId: string, save: WebSave): Promise<string | null>
    /**
     * Where a Blender file of the model would go, called `name`, until the user picks
     * somewhere else: in the folder they last saved into. And whether Blender is on this
     * computer, which makes it.
     */
    blendTarget(
      projectId: string,
      name: string
    ): Promise<{ at: string; blender: boolean }>
    /** Pick somewhere else for it, in a dialog that opens at `at`: null where none was. */
    pickBlend(at: string): Promise<string | null>
    /**
     * Have the agent make it, at `at`, in a session of its own apart from the project's
     * conversations (see `BlendMaking`): null once it is begun, or why it cannot be.
     */
    makeBlend(
      projectId: string,
      at: string,
      manner: Manner
    ): Promise<string | null>
    /** Stop making it. */
    stopBlend(projectId: string): Promise<void>
    /** How making a project's Blender file goes, or last went: null where none was asked. */
    blend(projectId: string): Promise<BlendMaking | null>
    /** How making one goes, as it changes. */
    onBlend(listener: (making: BlendMaking) => void): () => void
    /**
     * Show something the app saved since it was opened (a part, a zip, a board's
     * Gerbers: where one of the saves here said it went) picked out in its folder, in
     * Finder or the file manager. Anything else is not shown.
     */
    reveal(at: string): Promise<void>
    /**
     * save a drawing the app has made of a model, an SVG, somewhere the user picks:
     * `name` is what the file is called unless they call it something else
     */
    saveDrawing(name: string, svg: string): Promise<boolean>
    /**
     * save several such drawings together: in a new folder, called `folder`, made in a
     * folder the user picks
     */
    saveDrawings(
      folder: string,
      drawings: { name: string; svg: string }[]
    ): Promise<boolean>
  }
  reference: {
    /**
     * The reference scenes a project's model can be seen in: its own first, if it has
     * one, and then the app's, from those for the smallest things to those for the
     * biggest.
     */
    scenes(projectId: string): Promise<ReferenceSource[]>
  }
  tools: {
    /** A project's own tools, as they are written in its folder: none if it has none. */
    read(projectId: string): Promise<ToolSource[]>
  }
  boards: {
    /**
     * A project's circuit boards, in the order of their files: none if it has none. Their
     * built files come by the model's scheme, from <project id>.pcb.
     */
    read(projectId: string): Promise<BoardSummary[]>
    /**
     * Save a copy of what was built of a board, somewhere the user picks: the files a
     * board house makes it from, as one zip, or the board in 3D as a STEP file. Resolves
     * to whether it was saved.
     */
    save(
      projectId: string,
      boardId: string,
      what: "gerbers" | "step",
      /** what the copy is called, to begin with */
      name: string,
      /** where it was asked for: the board's card, or PCB mode's download menu */
      from: "card" | "menu"
    ): Promise<string | null>
    /**
     * A part as JLCPCB lists it now, by its number ("C25804"): null where it lists none
     * such. Rejects where it cannot be looked up.
     */
    part(number: string): Promise<JlcpcbPart | null>
    /**
     * Reckon what a board costs to have made, as it was last built: so many of it, all
     * assembled (see kit/board-cost.mjs). It shows in the board's `cost` once it is done.
     * Resolves to why it could not be, in a line, or null where it was.
     */
    cost(
      projectId: string,
      boardId: string,
      quantity: number,
      /** what asked: the panel opened on none, or one older than the build; or a person */
      from: "opened" | "regenerated" | "quantity"
    ): Promise<string | null>
  }
  secrets: {
    /**
     * The secrets a project's firmware has kept, by name, never what is in them (see
     * shared/secrets-format.ts); and why none can be kept on this computer, where none can.
     */
    list(
      projectId: string
    ): Promise<{ kept: KeptSecret[]; unavailable: string | null }>
    /** Take one away: the next time the board is sent its secrets, it is taken off it. */
    remove(
      projectId: string,
      firmware: string,
      name: string,
      board: string | null
    ): Promise<boolean>
  }
  firmware: {
    /** A project's firmware, by name: none if it has none. */
    read(projectId: string): Promise<FirmwareSummary[]>
    /**
     * Say what the user decided of a change one of its boards needs (a flag): change the
     * board, get round it in firmware, or leave it. The agent carries it out when it next
     * works on the firmware. Resolves to whether it was written down, or why not.
     */
    decide(
      projectId: string,
      firmware: string,
      flag: string,
      decision: Decision
    ): Promise<{ ok: true } | { ok: false; why: string }>
  }
  devices: {
    /**
     * Begin watching the boards plugged into this computer, for as long as the project
     * map shows them: resolves to those there now (see shared/devices-format.ts). None
     * until PlatformIO is on the computer, which an agent puts there when it first
     * builds a firmware: it is what lists them.
     */
    watch(): Promise<PluggedBoard[]>
    /** Stop watching them. */
    rest(): Promise<void>
    /**
     * Say a board (by `ignoreKey`) is none of a project's, for the map not to show it
     * beside its firmware; or that it may be again. Kept in the app's own data, whatever
     * version the project's folder holds. Resolves to whether it was written down.
     */
    ignore(projectId: string, key: string, ignore: boolean): Promise<boolean>
    /** Told as one is plugged in or pulled out, or says what it runs. */
    onChange(listener: (boards: PluggedBoard[]) => void): () => void
  }
  bench: {
    /**
     * Run one of a firmware's tests (or "watch") on the board plugged in on a port (see
     * electron/bench.ts). A script the user has not let run yet, or that has changed
     * since, is not begun: what it runs comes back, for them to be asked, and it is
     * begun with `allow`, the hash it came back with, once they have. Changed since
     * then, it is asked of again.
     */
    start(given: {
      projectId: string
      firmware: string
      port: string
      test: string
      /** what the run is known by, in what is told of it */
      run: string
      allow?: string
    }): Promise<BenchStarted>
    /** Stop the run of a firmware's test, where one is going. */
    stop(projectId: string, firmware: string): Promise<void>
    /** Told what a run says, a few lines at a time, by its key (`benchKey`). */
    onLines(
      listener: (key: string, run: string, lines: BenchLine[]) => void
    ): () => void
    /** Told when a run has ended, and how. */
    onEnded(
      listener: (key: string, run: string, end: BenchEnd) => void
    ): () => void
  }
  map: {
    /**
     * The map of a project's group (see shared/map-format.ts): it and the other projects
     * listed with it, each with its model, boards and firmware, and how they connect.
     * Null where the project is not there to be mapped.
     */
    read(projectId: string): Promise<ProjectMap | null>
  }
  assembly: {
    /** A project's assembly guides, the one written last first: none if it has none. */
    read(projectId: string): Promise<GuideSummary[]>
    /**
     * Have a guide made: of the whole model, or of the one thing picked out of it
     * (`of`). It is asked for in a conversation, as a message would be, or begins a new
     * one (null). Resolves to the conversation, or to null if it could not be asked.
     */
    make(
      projectId: string,
      conversationId: string | null,
      of: ObjectRef | null,
      manner: Manner
    ): Promise<string | null>
    /**
     * Open a guide in the browser, as a page of this machine's: the model's parts are
     * shown from where they are, and nothing is copied. `looks` is how the view draws
     * them, for the page to draw them the same.
     */
    open(projectId: string, guideId: string, looks: Looks): Promise<boolean>
    /**
     * Save a guide as one zip archive, somewhere the user picks, with the page and the
     * parts it shows in it: something to send to someone, or to put on a site.
     */
    save(projectId: string, guideId: string, looks: Looks): Promise<boolean>
    /**
     * Take a guide away: its file goes to the system's bin, where it can be had back
     * from. Not while an agent is at work in the project. Resolves to whether it went.
     */
    remove(projectId: string, guideId: string): Promise<boolean>
  }
  /** a project's inspiration board (see shared/inspiration-format.ts) */
  inspiration: {
    /**
     * The board as its folder has it, and which of its pictures the agent is looking at.
     * `codexModel` is the model chosen for Codex in the window, for Codex to look at the
     * pictures with where it is Codex that looks: null leaves that to Codex. (So too with
     * `save`.)
     */
    read(
      projectId: string,
      codexModel?: string | null
    ): Promise<InspirationState>
    /**
     * Put a picture's file in the board's folder, for the picture to go on the board.
     * Resolves to what it is kept as, or to null if it is no picture an agent can be
     * shown, or is too big. An animated GIF comes with the sheet of its frames, which
     * the agent is shown in its place (see MOST_GIF_BYTES).
     */
    add(
      projectId: string,
      picture: {
        name: string
        mimeType: string
        data: ArrayBuffer
        frames?: InspirationFrames & { data: ArrayBuffer }
      }
    ): Promise<{
      id: string
      file: string
      frames: InspirationFrames | null
    } | null>
    /**
     * The picture at a link pasted on the board, or the one the page at it puts forward
     * for itself: as it was fetched, for the window to make fit to be kept. Resolves to
     * null where there is none, or it cannot be had.
     */
    fetch(
      link: string
    ): Promise<{ name: string; mimeType: string; data: ArrayBuffer } | null>
    /**
     * Write the board as it is now. What the agent made of each picture is the app's to
     * keep, and is kept whatever is said of it here; the pictures that are no longer on
     * the board have their files go to the system's bin. Any picture the agent has not
     * looked at yet is looked at.
     */
    save(
      projectId: string,
      board: InspirationBoard,
      codexModel?: string | null
    ): Promise<void>
    /** Ask whether pictures are to be taken off the board: resolves to whether they are. */
    confirmRemove(
      projectId: string,
      what: { images: number; groups: string[] }
    ): Promise<boolean>
    /** Stop the agent looking at the pictures it has not got through yet. */
    stop(projectId: string): Promise<void>
    /** Show a picture's file, by what it is called, picked out in the board's folder. */
    reveal(projectId: string, file: string): Promise<void>
    /**
     * Save every picture on the board, as one zip archive, somewhere the user picks:
     * where it went, or null.
     */
    saveArchive(projectId: string): Promise<string | null>
    /** The board changed in the app's own process: the agent said what a picture is, say. */
    onChange(
      listener: (projectId: string, state: InspirationState) => void
    ): () => void
  }
  pictures: {
    /**
     * Keep a picture that is to go with a project's next message. Resolves to what it
     * is kept as, or to null if it is no picture an agent can be shown, or is too big.
     */
    add(
      projectId: string,
      picture: {
        name: string
        path?: string
        mimeType: string
        data: ArrayBuffer
      }
    ): Promise<Omit<Attached, "number"> | null>
    /** Forget one that was taken back off the message before it was sent. */
    drop(projectId: string, id: string): Promise<void>
    /**
     * A picture of a kind the window cannot read (a photo off an iPhone, in HEIC; a
     * scan, in TIFF), drawn again as one it can, by the system. Resolves to null where
     * the system cannot either.
     */
    redrawn(picture: {
      name: string
      mimeType: string
      data: ArrayBuffer
    }): Promise<{ mimeType: string; data: ArrayBuffer } | null>
  }
  thread: {
    items(projectId: string, conversationId: string): Promise<ThreadItem[]>
    /**
     * Say something in a conversation, or begin a new one with it (null). Resolves to
     * the conversation it went into, or to null if it could not be said.
     */
    send(
      projectId: string,
      conversationId: string | null,
      text: string,
      notes: PartNote[],
      objects: ObjectRef[],
      manner: Manner,
      /**
       * the reference scene on screen, by what it is known by, when that is what the
       * message is about
       */
      reference?: string | null,
      /** the pictures that go with it, as the app keeps them */
      pictures?: Attached[],
      /** the words picked out of the conversation that go with it, and what is said of each */
      quotes?: Quote[],
      /** the circuit board on screen, in PCB mode, by what it is known by: the message is about it */
      board?: string | null
    ): Promise<string | null>
    /**
     * Have Claude look over the model of files just opened, from what the view shows of
     * it: say what it is, and name and group its parts. Begins a conversation, and
     * resolves to it; or to null if this is not a project that is waiting for that.
     */
    lookOver(
      projectId: string,
      seen: Seen,
      manner: Manner
    ): Promise<string | null>
    /** stop whatever Claude is doing in the project */
    stop(projectId: string): Promise<void>
    /** stop the circuit board being made in the background in the project, if one is */
    stopJob(projectId: string): Promise<void>
    /**
     * Say at once something that is waiting its turn: what is being done in its
     * conversation is stopped for it.
     */
    sendNow(projectId: string, queuedId: string): Promise<void>
    /** take back something that is waiting its turn, before it is said */
    unqueue(projectId: string, queuedId: string): Promise<void>
    /** give a conversation a name to go by; given none, it goes by what was first said */
    rename(
      projectId: string,
      conversationId: string,
      name: string
    ): Promise<void>
    /**
     * Discard a version of the project: its conversation and its copy of the model are
     * taken away, once the user says yes to it. Not the main version, nor one at work.
     * Resolves to the conversation to show in its place, or null where it was not
     * discarded.
     */
    discard(projectId: string, conversationId: string): Promise<string | null>
    /**
     * Make a version the project's main one: its history becomes the project's main
     * branch, and the one that was main goes on a branch of its own. Resolves to
     * whether it was made so.
     */
    makeMain(projectId: string, conversationId: string): Promise<boolean>
    answer(
      projectId: string,
      permissionId: string,
      answer: PermissionAnswer
    ): Promise<void>
    /**
     * Answer what Claude asked: something said to each of its questions, in their
     * order, and nothing ("") to one that is left to it. Null leaves them all to it.
     */
    tell(
      projectId: string,
      questionId: string,
      answers: string[] | null
    ): Promise<void>
    /**
     * Give the secret the agent asked for (a "secret" item), which the app keeps, and
     * the agent goes on, never told what it is; or why it could not be kept.
     */
    keepSecret(
      projectId: string,
      itemId: string,
      value: string
    ): Promise<{ ok: true } | { ok: false; why: string }>
    /** Leave the secret the agent asked for ungiven. */
    skipSecret(projectId: string, itemId: string): Promise<void>
    onItem(
      listener: (
        projectId: string,
        conversationId: string,
        item: ThreadItem
      ) => void
    ): () => void
  }
  providers: {
    list(): Promise<Provider[]>
    /** change what is chosen about one; resolves to them all as they then are */
    change(
      id: ProviderId,
      patch: Partial<ProviderSettings>
    ): Promise<Provider[]>
    /** look at them again: what is installed, who is signed in, what models there are */
    check(): Promise<Provider[]>
    /** put in the newest version of one, the way it was installed */
    update(id: ProviderId): Promise<ProviderUpdated>
    /** install one using its makers' installer, switch it on, and look at it again */
    install(id: ProviderId): Promise<ProviderInstalled>
    /** start signing in to one in the browser, and look at it again once done */
    signIn(id: ProviderId): Promise<ProviderSignedIn>
    /** stop a sign-in that is under way */
    cancelSignIn(id: ProviderId): Promise<void>
    onChange(listener: (providers: Provider[]) => void): () => void
  }
  claude: {
    /** the commands and skills Claude Code has in a project's folder; none if it would not say */
    commands(projectId: string): Promise<Commands>
  }
  settings: {
    get(): Promise<Settings>
    /** opens the folder picker; resolves to the settings as they then are */
    chooseProjectsFolder(): Promise<Settings>
    /** show the folder new projects go in, making it if it is not there yet */
    revealProjectsFolder(): Promise<void>
    /**
     * Open what of other people's code goes out with the app, and under what terms
     * (scripts/licenses.mjs). False where there is none: it is written by a build, and
     * the app as it is worked on may not have been built.
     */
    openLicenses(): Promise<boolean>
    /** how much room that folder takes, in bytes: nothing, if it is not there yet */
    projectsFolderSize(): Promise<number>
    /** whether Claude is to look over files as they are opened; resolves likewise */
    setLookOver(on: boolean): Promise<Settings>
    /** whether the app is to send a count of how it is used; resolves likewise */
    setAnalytics(on: boolean): Promise<Settings>
    /** whether each conversation is to have the project its own way; resolves likewise */
    setVersions(on: boolean): Promise<Settings>
    /** how many days versions are kept as they were left; resolves likewise */
    setVersionsKeptDays(days: number): Promise<Settings>
    /**
     * How much room the copies of the versions, and what can be taken back, take, in
     * bytes. Copies that share what they have are counted whole: they may take less.
     */
    versionsRoom(): Promise<number>
    /**
     * Let go of all of it now, once the user says yes to it: every version's copy but
     * the main one's, and all that can be taken back. Resolves to the room it then
     * takes, or null where they said no.
     */
    clearVersions(): Promise<number | null>
  }
  analytics: {
    /** say that the view was put into one of these, for the app's count of its use */
    used(feature: Feature): void
  }
  /** the colours given parts by hand, kept in each project's folder (see shared/colours-format.ts) */
  colours: {
    /**
     * Write those of a project's parts into its folder, all of them as they are now: its
     * history has them a moment after the last, unless Claude is at work in it, whose
     * turn takes them in with the rest.
     */
    save(
      projectId: string,
      parts: PartColours,
      materials: PartMaterials
    ): Promise<void>
    /**
     * Those the window kept itself, before they were kept in the folders, each put where
     * it belongs where nothing is there already: by project, and, put aside for a
     * conversation, by `<project>/<conversation>`, into that conversation's version.
     * Resolves to those that could not be written there (a folder that is not there
     * now, say), by the same keys: to be tried again another time.
     */
    adopt(kept: Record<string, PartColours>): Promise<string[]>
  }
  /** the themes there are beside the app's own look (see shared/theme-format.ts) */
  themes: {
    list(): Promise<Theme[]>
    /**
     * Write a theme, called by its name (numbered where that is taken), and give it back
     * as written: a new one, or one saved again in place of its file (`replacing`, what
     * that was called). Run from a checkout only: made into a package, the app writes none.
     */
    save(theme: Omit<Theme, "id">, replacing?: string): Promise<Theme>
    /** take one away, likewise from a checkout only; resolves to the themes left */
    remove(id: string): Promise<Theme[]>
    /** what is changed of the app's own look, under every theme, and what it is called */
    defaults(): Promise<Defaults>
    /** write that, likewise from a checkout only, and give it back as written */
    saveDefaults(defaults: Defaults): Promise<Defaults>
  }
  account: {
    get(): Promise<AccountState>
    /** open the sign-in page in the browser: what comes of it is heard of as it comes */
    signIn(): Promise<void>
    /** open the sign-in page again, where it is being signed in on */
    openPage(): Promise<void>
    /** sign in with the code the page shows: what went wrong, where something did */
    paste(code: string): Promise<string | null>
    /** stop signing in */
    cancel(): Promise<void>
    /** ask the server again what there is of the account */
    refresh(): Promise<void>
    signOut(): Promise<void>
    /** delete the account and all of it on the server: what went wrong, where something did */
    remove(): Promise<string | null>
    onChange(listener: (state: AccountState) => void): () => void
  }
  cloud: {
    get(): Promise<CloudState>
    /** back the projects up now (and from then on, by itself): how it goes is heard of */
    backUp(): Promise<void>
    /** stop backing up: what was sent is kept, and not sent again */
    stop(): Promise<void>
    /** the projects, here and on Enclose Cloud, as backed up or not: null where it can't say */
    projects(): Promise<CloudProject[] | null>
    /** show a file left out for being too big, in its folder */
    reveal(path: string): Promise<void>
    /** bring these projects back from Enclose Cloud, onto this computer */
    restore(ids: string[]): Promise<void>
    onChange(listener: (state: CloudState) => void): () => void
  }
  shares: {
    get(): Promise<SharesState>
    /** share a group, or publish it again: how it goes is heard of */
    publish(group: string): Promise<void>
    /** stop sharing a group: what went wrong, where something did */
    stop(group: string): Promise<string | null>
    /** forget what went wrong sharing one, the last time */
    dismiss(): Promise<void>
    /** open a share's page in the browser */
    open(group: string): Promise<void>
    onChange(listener: (state: SharesState) => void): () => void
  }
  update: {
    get(): Promise<Update>
    /**
     * Look for a newer version now: whether the look got through, once it is over (what
     * it found is heard of as ever); null where this copy of the app is not updated by
     * the app, but by what installed it, or is not a release at all.
     */
    check(): Promise<boolean | null>
    /** fetch the newer version there is: how far along it is, is heard of as it comes */
    download(): Promise<void>
    /**
     * Start the app again as the version that was fetched. Asks first, where an agent
     * is in the middle of something that this would stop.
     */
    restart(): Promise<void>
    onChange(listener: (update: Update) => void): () => void
  }
  viewport: {
    onRequest(listener: (request: ViewportRequest) => void): () => void
    respond(response: ViewportResponse): void
  }
}

export const CHANNEL = {
  portingState: "porting:state",
  portingChanged: "porting:changed",
  projectsList: "projects:list",
  projectsAdd: "projects:add",
  projectsOpen: "projects:open",
  projectsCreate: "projects:create",
  projectsExample: "projects:example",
  projectsExampleProgress: "projects:example-progress",
  projectsRename: "projects:rename",
  projectsPin: "projects:pin",
  projectsRenameGroup: "projects:rename-group",
  projectsHide: "projects:hide",
  projectsHideGroup: "projects:hide-group",
  projectsDelete: "projects:delete",
  projectsShowInFolder: "projects:show-in-folder",
  projectsMove: "projects:move",
  projectsTrustSettings: "projects:trust-settings",
  projectsReveal: "projects:reveal",
  projectsLocate: "projects:locate",
  projectsTrustCode: "projects:trust-code",
  projectsShow: "projects:show",
  projectsChanged: "projects:changed",
  projectsStarted: "projects:started",
  modelRead: "model:read",
  modelSaveCopy: "model:save-copy",
  modelSaveCopies: "model:save-copies",
  modelSaveArchive: "model:save-archive",
  modelSaveMeshes: "model:save-meshes",
  modelSaveWeb: "model:save-web",
  modelBlendTarget: "model:blend-target",
  modelPickBlend: "model:pick-blend",
  modelMakeBlend: "model:make-blend",
  modelStopBlend: "model:stop-blend",
  modelBlend: "model:blend",
  modelBlendChanged: "model:blend-changed",
  modelReveal: "model:reveal",
  modelSaveDrawing: "model:save-drawing",
  modelSaveDrawings: "model:save-drawings",
  modelNameGroup: "model:name-group",
  referenceScenes: "reference:scenes",
  toolsRead: "tools:read",
  boardsRead: "boards:read",
  boardsSave: "boards:save",
  boardsPart: "boards:part",
  boardsCost: "boards:cost",
  firmwareRead: "firmware:read",
  firmwareDecide: "firmware:decide",
  mapRead: "map:read",
  devicesWatch: "devices:watch",
  devicesRest: "devices:rest",
  devicesIgnore: "devices:ignore",
  devicesChanged: "devices:changed",
  benchStart: "bench:start",
  benchStop: "bench:stop",
  benchLines: "bench:lines",
  benchEnded: "bench:ended",
  assemblyRead: "assembly:read",
  assemblyMake: "assembly:make",
  assemblyOpen: "assembly:open",
  assemblySave: "assembly:save",
  assemblyRemove: "assembly:remove",
  inspirationRead: "inspiration:read",
  inspirationAdd: "inspiration:add",
  inspirationFetch: "inspiration:fetch",
  inspirationSave: "inspiration:save",
  inspirationConfirmRemove: "inspiration:confirm-remove",
  inspirationStop: "inspiration:stop",
  inspirationReveal: "inspiration:reveal",
  inspirationSaveArchive: "inspiration:save-archive",
  inspirationChanged: "inspiration:changed",
  picturesAdd: "pictures:add",
  picturesDrop: "pictures:drop",
  picturesRedrawn: "pictures:redrawn",
  threadItems: "thread:items",
  threadSend: "thread:send",
  threadLookOver: "thread:look-over",
  threadStop: "thread:stop",
  threadStopJob: "thread:stop-job",
  threadSendNow: "thread:send-now",
  threadUnqueue: "thread:unqueue",
  threadRename: "thread:rename",
  threadDiscard: "thread:discard",
  threadMakeMain: "thread:make-main",
  threadAnswer: "thread:answer",
  threadTell: "thread:tell",
  threadKeepSecret: "thread:keep-secret",
  threadSkipSecret: "thread:skip-secret",
  secretsList: "secrets:list",
  secretsRemove: "secrets:remove",
  threadItem: "thread:item",
  changesUndo: "changes:undo",
  changesRedo: "changes:redo",
  versionsShow: "versions:show",
  versionsTurned: "versions:turned",
  versionsBegun: "versions:begun",
  providersList: "providers:list",
  providersChange: "providers:change",
  providersCheck: "providers:check",
  providersUpdate: "providers:update",
  providersInstall: "providers:install",
  providersSignIn: "providers:sign-in",
  providersCancelSignIn: "providers:cancel-sign-in",
  providersChanged: "providers:changed",
  claudeCommands: "claude:commands",
  settingsGet: "settings:get",
  settingsChooseProjectsFolder: "settings:choose-projects-folder",
  settingsRevealProjectsFolder: "settings:reveal-projects-folder",
  settingsOpenLicenses: "settings:open-licenses",
  settingsProjectsFolderSize: "settings:projects-folder-size",
  settingsSetLookOver: "settings:set-look-over",
  settingsSetAnalytics: "settings:set-analytics",
  settingsSetVersions: "settings:set-versions",
  settingsSetVersionsKeptDays: "settings:set-versions-kept-days",
  settingsVersionsRoom: "settings:versions-room",
  settingsClearVersions: "settings:clear-versions",
  analyticsUsed: "analytics:used",
  themesList: "themes:list",
  themesSave: "themes:save",
  themesRemove: "themes:remove",
  themesDefaults: "themes:defaults",
  themesSaveDefaults: "themes:save-defaults",
  coloursSave: "colours:save",
  coloursAdopt: "colours:adopt",
  updateGet: "update:get",
  updateDownload: "update:download",
  updateRestart: "update:restart",
  updateCheck: "update:check",
  updateChanged: "update:changed",
  accountGet: "account:get",
  accountSignIn: "account:sign-in",
  accountOpenPage: "account:open-page",
  accountPaste: "account:paste",
  accountCancel: "account:cancel",
  accountRefresh: "account:refresh",
  accountSignOut: "account:sign-out",
  accountRemove: "account:remove",
  accountChanged: "account:changed",
  cloudGet: "cloud:get",
  cloudBackUp: "cloud:back-up",
  cloudStop: "cloud:stop",
  cloudProjects: "cloud:projects",
  cloudReveal: "cloud:reveal",
  cloudRestore: "cloud:restore",
  cloudChanged: "cloud:changed",
  sharesGet: "shares:get",
  sharesPublish: "shares:publish",
  sharesStop: "shares:stop",
  sharesDismiss: "shares:dismiss",
  sharesOpen: "shares:open",
  sharesChanged: "shares:changed",
  viewportRequest: "viewport:request",
  viewportResponse: "viewport:response",
} as const

/**
 * The scheme the window loads model files through: cad-model://<project id>/<file>.
 * The files of a reference scene come the same way, from a host that says whose it is:
 * <project id>.reference for a project's own, and <name>.scene for one of the app's.
 * And so do the pictures put with a project's messages: <project id>.picture; and its
 * circuit boards, from the folder they are in: <project id>.pcb. A project's model as
 * the app builds it while an agent writes it (electron/drafts.ts) is <project id>.draft.
 * The pictures on its inspiration board are <project id>.inspiration.
 */
export const MODEL_SCHEME = "cad-model"
export const SCENE_HOST = { own: "reference", app: "scene" } as const
export const PICTURE_HOST = "picture"
export const BOARD_HOST = "pcb"
export const DRAFT_HOST = "draft"
export const INSPIRATION_HOST = "inspiration"
