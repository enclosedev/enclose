// The app's own tools: what an agent sees the model with, and the one thing it changes a
// model with on looking it over. Claude Code is handed them in-process, through its SDK.
// Codex and Grok cannot be: they are told an address on this machine instead, where the
// same tools answer as MCP servers over HTTP for as long as a turn lasts.
import { randomBytes } from "node:crypto"
import http from "node:http"
import type { AddressInfo } from "node:net"

import { z } from "zod"

import type { ViewportAsked } from "../shared/api"
import {
  ASSEMBLY_FOLDER,
  NEED_ICONS,
  type GuideGiven,
} from "../shared/assembly-format"
import { MAKING_STEPS, type MakingStep } from "../shared/board-format"
import { VIAS, type Via } from "../shared/map-format"
import type { Arrangement } from "./imports"

/** What a tool gives back: words, or a picture. */
export type ToolResult = {
  content: (
    | { type: "text"; text: string }
    | { type: "image"; data: string; mimeType: string }
  )[]
  isError?: boolean
}

/** One of the app's tools, as any agent is given it. */
export type AppTool = {
  name: string
  description: string
  /** what it takes, field by field; nothing, for a tool that takes nothing */
  shape: z.ZodRawShape
  run: (given: never) => Promise<ToolResult>
}

/** A tool, with what it is run with checked against what it says it takes. */
function appTool<Shape extends z.ZodRawShape>(
  name: string,
  description: string,
  shape: Shape,
  run: (given: z.infer<z.ZodObject<Shape>>) => Promise<ToolResult>
): AppTool {
  return { name, description, shape, run: run as AppTool["run"] }
}

const words = (text: string): ToolResult => ({
  content: [{ type: "text", text }],
})
const failed = (error: unknown): ToolResult => ({
  ...words(error instanceof Error ? error.message : String(error)),
  isError: true,
})
const told = (value: unknown) => words(JSON.stringify(value, null, 1))

/** What each set of tools is called, as the server an agent finds them under. */
export const VIEWPORT = "viewport"
export const MODEL = "model"
export const ASSEMBLY = "assembly"
export const VERSIONS = "versions"
export const BOARDS = "boards"
export const PROJECTS = "projects"
export const FIRMWARE = "firmware"

/**
 * The tools an agent sees what the user sees with. `ask` puts a question to the window.
 * With `trying`, it has the two as well that a project's own tools are tried with: the
 * ones made for the user to work the model with (see shared/tool-format.ts). And the
 * one it shows the user which parts of the model it is at work on with.
 */
export function viewportTools(
  ask: (asked: ViewportAsked) => Promise<unknown>,
  trying = false
): AppTool[] {
  return [
    ...seeing((kind) => ask({ kind })),
    ...(trying ? [...tryingTools(ask), workingOn(ask)] : []),
  ]
}

/**
 * What an agent shows the user which parts it took them to mean with: in the view those
 * parts keep their colours and the rest of the model is drawn by its lines alone, for
 * as long as its turn lasts.
 */
function workingOn(ask: (asked: ViewportAsked) => Promise<unknown>): AppTool {
  return appTool(
    "working_on",
    "Show the user which parts of the model you are at work on. In the view those parts keep their colours and every other part is drawn as an outline of itself, seen through, until your turn ends: so the user sees at once which parts you took them to mean. Call it as soon as you know which parts a change is to, before you make the change, and again with the right parts if it turns out to be others. Parts you add or change after calling it are shown in colour too. It changes nothing in the model or its files, and a screenshot is still of the whole model as it is. An empty list puts the whole model back in colour.",
    {
      parts: z
        .array(z.string())
        .describe(
          "The ids of the parts, as the parts tool gives them: the ones the user means, and no others. Not the parts that only move or are resized because of the change."
        ),
    },
    async ({ parts }) => ask({ kind: "working", parts }).then(told, failed)
  )
}

/** What a project's own tools are tried with: how they stand, and a hand on a control. */
function tryingTools(
  ask: (asked: ViewportAsked) => Promise<unknown>
): AppTool[] {
  return [
    appTool(
      "tools",
      "The project's own tools (the files in tools/), as the app has them loaded right now: for each its name, every control with its current value, and its error if it failed to load or run. Opens the Tools panel in the view if it is not open. Call it after writing or changing a tool, to see that it loaded.",
      {},
      async () => ask({ kind: "tools" }).then(told, failed)
    ),
    appTool(
      "tool",
      "Work one control of one of the project's own tools, as the user's hand would: set its value, or press one of its buttons. The model in the view moves as the tool has it. Returns that tool as it stands once what it set moving has come to rest (or after six seconds, if it has not); take a screenshot afterwards to see the model.",
      {
        tool: z.string().describe('The tool, by its file\'s name: "clock".'),
        control: z.string().describe("The control, by its key in controls."),
        value: z
          .union([
            z.number(),
            z.boolean(),
            z.string(),
            z.tuple([z.number(), z.number()]),
          ])
          .optional()
          .describe(
            "What to set it to: a number for a slider, [x, y] for a pad, true or false for a toggle, an option's id for a choice or a list, a colour's name for a palette."
          ),
        press: z
          .string()
          .optional()
          .describe("For buttons: the id of the one to press."),
      },
      async (use) => ask({ kind: "tool", use }).then(told, failed)
    ),
  ]
}

function seeing(
  ask: (kind: "screenshot" | "selection" | "parts") => Promise<unknown>
): AppTool[] {
  return [
    appTool(
      "screenshot",
      "The 3D viewport exactly as the user sees it right now, as an image: same camera, same exploded/section/see-through settings. Where the user has another project open in the app, it is this project's model drawn off screen as the view opens with it, and a note says so.",
      {},
      async () => {
        try {
          const shot = (await ask("screenshot")) as {
            data: string
            mimeType: string
            /** said with a picture that is not of the view as the user has it */
            note?: string
          }
          return {
            content: [
              { type: "image", data: shot.data, mimeType: shot.mimeType },
              ...(shot.note
                ? [{ type: "text" as const, text: shot.note }]
                : []),
            ],
          }
        } catch (error) {
          return failed(error)
        }
      }
    ),
    appTool(
      "selection",
      "The part the user has selected in the viewport, with the point they clicked (model coordinates, mm). Where they selected a whole object and not one part, piece gives what the app calls it and the ids of all its parts, and the rest is where on it they clicked. Null if nothing is selected.",
      {},
      async () => ask("selection").then(told, failed)
    ),
    appTool(
      "parts",
      "Every part of the model on screen: id, label, the group it is listed under (its id, and groupLabel for what it goes by), bounding box in model coordinates (mm), whether it is currently shown, its colour (the user's, or the model's own) and the material the user gave it, as it is set (null if none). byHand marks a part the user has put in another group than the manifest has it in, by hand in the app: that is the group given here.",
      {},
      async () => ask("parts").then(told, failed)
    ),
  ]
}

/**
 * On a model's being looked over, the one thing an agent can change it with: the names
 * and groups of its parts, which `arrange` writes down and builds. `scenes` are the
 * reference scenes the app has, by what each is known by, for it to say which suits.
 */
export function modelTools(
  arrange: (given: Arrangement) => Promise<string>,
  scenes: string[] = []
): AppTool[] {
  return [
    appTool(
      "arrange",
      "Name and group the parts of the model that has just been made of the user's CAD files. Writes the names and groups into the project's model.py and builds it again; the view then shows the model so. Call it once, with every part.",
      {
        what: z
          .string()
          .describe(
            'What the thing is, in a few plain words: "a planetary clock movement".'
          ),
        name: z
          .string()
          .optional()
          .describe(
            'What the project is to be called, which is the model\'s title too: the thing\'s name, in one to three plain words ("Cloque", "Planetary clock"). Left out, it keeps the name of the file it was opened from.'
          ),
        reference: z
          .string()
          .optional()
          .describe(
            `Which of the app's reference scenes the thing is best seen in, by where it is used${scenes.length > 0 ? `: ${scenes.join(" or ")}` : ""}.`
          ),
        groups: z
          .array(
            z.object({
              name: z.string().describe("Short and plain."),
              outside: z
                .boolean()
                .optional()
                .describe(
                  "True if the parts in it enclose the rest: the app can then show what is inside through them."
                ),
            })
          )
          .describe("In the order the list of parts is to show them."),
        parts: z
          .array(
            z.object({
              id: z.string().describe("As in the list you were given."),
              name: z.string().describe("What the part is to go by."),
              group: z.string().describe("The name of one of the groups."),
            })
          )
          .describe("Every part of the model."),
      },
      async (given) => arrange(given).then(words, failed)
    ),
  ]
}

/**
 * What an agent writes an assembly guide with (see shared/assembly-format.ts). `write`
 * checks what it gives against the model and files it, and says in a line what came of
 * it: or rejects, in words the guide can be mended by.
 */
export function assemblyTools(
  write: (given: GuideGiven) => Promise<string>
): AppTool[] {
  const three = z.array(z.number()).length(3)
  return [
    appTool(
      "guide",
      `Write an assembly guide for the model: how the thing is put together, a step at a time. The app checks it against the model's parts, files it in ${ASSEMBLY_FOLDER}/ as the next version of the guide to that thing, and shows its cover in the Assembly view; the user opens it there as a page that shows the model's own parts going on step by step. Give the whole guide each time. Called again in the same turn, it takes the place of what the turn wrote before.`,
      {
        title: z
          .string()
          .describe(
            'What the guide is to putting together: the thing, as the model is called ("Counter stool"), or for a guide to part of it, that part ("Footrest").'
          ),
        summary: z
          .string()
          .optional()
          .describe(
            "A line or two for the top of the guide: what is being put together, and anything to know before starting."
          ),
        needs: z
          .array(
            z.object({
              name: z
                .string()
                .describe(
                  'What it is, in a few words, with its size: "4 mm hex key", "Wood glue".'
                ),
              icon: z
                .enum(NEED_ICONS)
                .optional()
                .describe(
                  "The picture the page shows it with: whichever of these it is, or is nearest to. Left out, the page goes by the name."
                ),
            })
          )
          .describe(
            "What is needed that is no part of the model: tools, glue, something to stand the thing on, a second person. Every guide says: the page has a place for it at its top. Empty only for a thing that goes together by hand alone, which the page then says."
          ),
        already: z
          .array(z.string())
          .optional()
          .describe(
            "For a guide to part of the model: the ids of the parts that are there before the first step, which the guide's parts are fitted to. They are shown from the start, and no step puts them on."
          ),
        cover: z
          .object({
            view: three
              .optional()
              .describe(
                "Where the thing is drawn from on the cover: the way from it to the eye, [x, y, z] in the model's frame, any way at all and not only a corner. Choose the angle it looks its best from, as a product is shown in an advertisement: [1, -2, 0.5] is a low three-quarter view from the front right, [0, -1, 0.1] square on from the front, [1, 0, 0] in profile, [0.3, -0.5, 1] from nearly overhead. Left out, the front right corner, from above."
              ),
            parts: z
              .array(z.string())
              .optional()
              .describe(
                "The ids of the parts the cover is filled with: the feature that makes the thing desirable, and says at a glance what it is (a stool's seat and backrest, a lamp's shade and arm). The whole thing is still drawn, as big as makes these fill the sheet under its title, and the rest of it runs off the sheet's edge. Left out, all of it is fitted on."
              ),
          })
          .describe(
            "How the thing is drawn on the guide's cover: a large line drawing under a small title, with all of the sheet below the title to itself. Compose it as an art director would an Apple advertisement: one product, shown from its most flattering angle, close and cropped with confidence, so that it is wanted before it is understood."
          ),
        steps: z
          .array(
            z.object({
              title: z
                .string()
                .describe('What is done, in a few words: "Fit the seat".'),
              text: z
                .string()
                .describe(
                  "How, said to the person doing it: which way round, what it goes into, what holds it, how tight. Two to four plain sentences."
                ),
              parts: z
                .array(z.string())
                .describe(
                  "The ids of the parts that go on in this step: one kind of part, going on one way, since the page brings them in together as one. Two parts of which one is fitted to the other are two steps, and never one. Parts of different kinds are one step only where they come to the reader as one piece (a bought movement, a motor). A part goes on in one step only; a step that only turns the thing over, checks it, or fits a sub-assembly has none."
                ),
              sub: z
                .string()
                .optional()
                .describe(
                  'For a step done to a sub-assembly, something put together on the table before it goes on to the main thing (a dot pressed into its ring, gears on the carrier they turn in): what that sub-assembly is called, as the reader is told ("Outer ring"). Every step that makes it up gives the same name; its first lays down the part the rest go on to. The page shows it alone in those steps, close to, with nothing else of the model in sight. Left out, the step is done to the main thing.'
                ),
              fits: z
                .array(z.string())
                .optional()
                .describe(
                  'The sub-assemblies that go on in this step, each whole, by the names their steps gave as "sub". The page brings all of each in as one piece, from this step\'s "from". Every sub-assembly is fitted by one step, which comes after all of its own and is not one of them.'
                ),
              from: three
                .optional()
                .describe(
                  "Where these parts come from, as [x, y, z] in mm from where they end up, in the model's frame (Z up): [0, 0, 60] has them come down from 60 mm above. Give the way they really go on, clear of what is already there: it is the same for every part of the step. Leave it out only where the parts of a step go on from different sides, as four bolts through four legs do: each then comes in its own way from outside."
                ),
              view: three
                .optional()
                .describe(
                  "Which corner of the model the step is seen from. The page always looks at the model from one of its corners, as a blueprint does, and only the signs here count: [1, -1, 1] is from the right, the front and above, which is where it begins; [-1, -1, 1] from the left; [1, 1, 1] from behind; [1, -1, -1] from underneath. Left out, the view is as the last step done to the same thing had it: a sub-assembly's views are its own."
                ),
              tip: z
                .string()
                .optional()
                .describe(
                  "Something to take care over in this step, in a sentence: a caution, a knack, a thing to check. The page sets it apart under the step with a lamp beside it, so whenever a step has one it goes here, and never in text."
                ),
            })
          )
          .describe(
            "In the order they are done, one thing done to a step: as many as there are things to do, down to the single part. A part that is joined to another before the two go on is not left to the words: it has steps of its own, as a sub-assembly."
          ),
      },
      async (given) => write(given).then(words, failed)
    ),
  ]
}

/**
 * What an agent begins a new version of the project with (see versions.ts): a
 * conversation of its own, which goes on from the model as it is and leaves the one it
 * was asked for in as it was. `begin` is given what the user asked for, and says what
 * the agent is to do now: or rejects, in words it can tell the user why by.
 */
export function versionTools(
  begin: (brief: string) => Promise<string>
): AppTool[] {
  return [
    appTool(
      "begin",
      "Begin a new version of the project, when the user asks for one: a new conversation, which starts from the model as it is now and goes its own way, while this conversation keeps the model as it is. Call it before you change anything, and once in a turn. When this turn ends, the app opens the new conversation, puts your brief there as the user's own message, takes the user to it, and you carry on from there. Called again in the same turn, it takes the place of the brief the turn gave before.",
      {
        brief: z
          .string()
          .describe(
            'What the user wants done in the new version, written as they would have written it to you, in their voice ("Make the lid 10 mm taller and give it a hinge at the back"). It is all the new conversation knows of this one, so it has to stand by itself: every size, name and choice they gave that bears on it goes in, and a part is named by its id with @ (@lid). Say what is to be done, and not that a new version is wanted: that it is one is known there. Pictures that came with the message you are answering go with it by themselves.'
          ),
      },
      async ({ brief }) => begin(brief).then(words, failed)
    ),
  ]
}

/** A new project an agent asks for: what is to be made in it, and what it begins with. */
export type NewProject = {
  brief: string
  /** it begins with a copy of this project's files, and not empty */
  copy: boolean
  /** the parts of this model it is to be made of alone, by id: none, for all of it */
  parts: string[]
}

/** A change an agent hands over to another project of its group, to be made there. */
export type HandOver = { project: string; brief: string }

/**
 * How this project connects to another of its group, or two of its boards to each
 * other (`project` null), as an agent writes it down for the project map: or takes it
 * back (`remove`).
 */
export type Linked = {
  project: string | null
  via: Via
  why: string
  here: string | null
  there: string | null
  remove: boolean
}

/**
 * What an agent begins a new project with, beside the one it is working in, with what the
 * user wants made there; and, where the project is one of a group, what it hands a change
 * over to another of them with (`hand`, by the names of those it can: `others`). Each
 * says what the agent is to do now, or rejects, in words it can tell the user why by.
 */
export function projectTools(
  start: (asked: NewProject) => Promise<string>,
  hand?: {
    others: string[]
    over: (asked: HandOver) => Promise<string>
  },
  link?: { others: string[]; write: (asked: Linked) => Promise<string> }
): AppTool[] {
  const others = [...new Set(link?.others ?? [])]
  return [
    ...(hand
      ? [
          appTool(
            "hand_over",
            "Hand a change over to another project of this one's group, to be made there: one that a change here calls for (a connector moved here, its mate moved there), or one the user asks for in that project. Never change that project's files yourself. When this turn ends, the app says your brief in that project's latest conversation, as a message to the agent at work there, which makes the change in its own history; it waits its turn there if that agent is busy. Called again for the same project in the same turn, it takes the place of what was handed over to it before.",
            {
              project: z
                .enum([...new Set(hand.others)] as [string, ...string[]])
                .describe("The project to hand it over to, by its name."),
              brief: z
                .string()
                .describe(
                  "What is to change in that project, and why, for the agent there, which knows nothing of this conversation: what was changed here that it follows from, with every size, name, pin and place it has to match, and what it has to keep fitting. Written as a request, in the user's voice."
                ),
            },
            async ({ project, brief }) =>
              hand.over({ project, brief }).then(words, failed)
          ),
        ]
      : []),
    ...(link
      ? [
          appTool(
            "link",
            `Write down how things connect, for the project map, where the user sees the model, its circuit boards and their firmware as cards, joined by lines with a symbol in the middle for what joins them: two of this project's boards (a cable between them, one plugged onto the other)${others.length > 0 ? ", or this project and another of its group (the mic's board talking to the speaker's over Bluetooth, the speaker sitting in the stand)" : ""}. Call it once they connect, or the way they do changes. Written in this project's folder, as this version has it; again for the same two things, it takes the place of what was said before.`,
            {
              ...(others.length > 0
                ? {
                    project: z
                      .enum(others as [string, ...string[]])
                      .optional()
                      .describe(
                        "The other project, by its name; left out for two boards of this one."
                      ),
                  }
                : {}),
              via: z
                .enum(VIAS)
                .describe(
                  "What joins them, drawn as its symbol on the line: wire (any cable, connector, ribbon, header or solder), bluetooth, wifi, radio (LoRa, Zigbee, ESP-NOW, another radio), usb, or fitted (one sits in or on the other, with nothing electrical between them)."
                ),
              why: z
                .string()
                .describe(
                  'How the two connect, in 14 words or fewer, read at a glance beside the symbol: "6-pin FFC into J3: I2S audio and 3.3 V", "BLE audio to the speaker", "Sits in the base, held by 4 M3 screws". The thing that joins them, and what goes across it.'
                ),
              here: z
                .string()
                .optional()
                .describe(
                  "The board of this project at this end, by what it is known by (its file's name without .circuit.tsx), where a board is."
                ),
              there: z
                .string()
                .optional()
                .describe(
                  "The board at the other end, likewise: of the other project, or another of this one's."
                ),
              remove: z
                .boolean()
                .optional()
                .describe(
                  "Take back what was written of the two, where they no longer connect: with no board named, all of what was written of that project."
                ),
            },
            async (given: {
              project?: unknown
              via: Via
              why: string
              here?: string
              there?: string
              remove?: boolean
            }) =>
              link
                .write({
                  project:
                    typeof given.project === "string" ? given.project : null,
                  via: given.via,
                  why: given.why,
                  here: given.here?.trim() || null,
                  there: given.there?.trim() || null,
                  remove: given.remove ?? false,
                })
                .then(words, failed)
          ),
        ]
      : []),
    appTool(
      "start",
      "Start a new project, when the user asks for one, or says yes to one you offered: a project of its own, in this project's group beside it, as another part of the same thing; this one is left as it is. It begins empty, or with a copy of this project's files, to be made from the whole of this model or from some of its parts. Call it before you change anything, and once in a turn. When this turn ends, the app makes the project, as it makes any new one, opens a conversation there with your brief as the user's own message, takes the user to it, and the work goes on there. Called again in the same turn, it takes the place of what the turn asked for before.",
      {
        brief: z
          .string()
          .describe(
            'What the user wants made in the new project, written as they would have written it to you, in their voice ("Make this lid on its own, with a hinge at the back"). It is all the new project knows of this conversation, so it has to stand by itself: every size, name and choice they gave that bears on it goes in. Say what is to be made, and not that a new project is wanted: that it is one is known there. Pictures that came with the message you are answering go with it by themselves.'
          ),
        copy: z
          .boolean()
          .describe(
            "Whether the new project begins with a copy of this project's files (true), as it does where it is to be made from this model or a part of it; or empty (false), for something new altogether."
          ),
        parts: z
          .array(z.string())
          .optional()
          .describe(
            "Where it is to be made of some of this model's parts alone, and not of the whole of it: their ids, as the manifest has them (every part of each object the user picked out). Only with copy."
          ),
      },
      async ({ brief, copy, parts }) =>
        start({
          brief,
          copy: copy || (parts?.length ?? 0) > 0,
          parts: parts ?? [],
        }).then(words, failed)
    ),
  ]
}

/**
 * What an agent has a circuit board made in detail with, in the background, beside the
 * conversation, and what it reaches that with once it is under way: something the user
 * said for it, or its being stopped. Each answers in words, or fails with why.
 */
export function boardTools(job: {
  make: (board: string, brief: string) => Promise<string>
  tell: (note: string) => Promise<string>
  stop: () => Promise<string>
}): AppTool[] {
  return [
    appTool(
      "make",
      "Have one of the project's circuit boards made in detail in the background, beside this conversation, once the user has said they want the detailed board now. The board's file (pcb/<board>.circuit.tsx) and its board.json are there already, as you set the board up: the rough board, fitted into the model. When this turn ends, the app has another agent make that board in detail, in a card of its own in this conversation, and the conversation goes on meanwhile; the model is locked until it is done. Call it once, at the end of the turn.",
      {
        board: z
          .string()
          .describe(
            'The board, by what it is known by: its file\'s name without .circuit.tsx ("main").'
          ),
        brief: z
          .string()
          .describe(
            "What the board is to be, for the agent that makes it, which knows nothing of this conversation: what it does, every part and choice the user has asked for or agreed to, what the board has to fit and connect to in the model (the outline, holes and connectors the case was shaped round), and anything still to decide."
          ),
      },
      async ({ board, brief }) => job.make(board, brief).then(words, failed)
    ),
    appTool(
      "tell",
      'Pass something on to the agent making a circuit board in the background: what the user said that bears on the board ("use a blue LED"), or a size of the model it has to go by. It is told as soon as it can be.',
      {
        note: z
          .string()
          .describe(
            "What to tell it, standing by itself, in the user's words where they are theirs."
          ),
      },
      async ({ note }) => job.tell(note).then(words, failed)
    ),
    appTool(
      "stop",
      "Stop the circuit board being made in the background: only when the user agrees to it, so that the model can be changed now. What was made of the board so far stays in its files.",
      {},
      async () => job.stop().then(words, failed)
    ),
  ]
}

/**
 * The tools a firmware's secrets are asked for and sent to a board with (see
 * shared/secrets-format.ts): what is in one never reaches the agent, only its name.
 */
export function firmwareTools(secrets: {
  ask: (asked: {
    firmware: string
    name: string
    about: string
    port: string | null
  }) => Promise<string>
  list: (firmware: string) => Promise<string>
  send: (firmware: string, port: string) => Promise<string>
}): AppTool[] {
  const firmware = z
    .string()
    .describe('The firmware, by its folder in firmware/ ("main").')
  return [
    appTool(
      "ask_secret",
      "Ask the user for a secret a firmware reads with enclose::secret(\"NAME\") (a Wi-Fi password, an API key, a device's own key): they put it in a box of its own in the conversation, and the app keeps it encrypted on this computer, never in the project. You never see it: only whether it was kept. It waits for them; ask for one secret at a time, each when the firmware first needs it, and only where none is kept yet (secrets lists those that are). It is kept for every board of the firmware, or, with port, for the board plugged in there alone (a key of that device's own).",
      {
        firmware,
        name: z
          .string()
          .describe(
            "What the code reads it by: a capital letter, then capitals, digits and _, 15 at most (WIFI_PASSWORD)."
          ),
        about: z
          .string()
          .describe(
            'What it is, in a few words the user knows it by: "The password of the Wi-Fi the speaker joins".'
          ),
        port: z
          .string()
          .optional()
          .describe(
            "Only for a secret of one board's own: the port that board is plugged in on, as devices lists it."
          ),
      },
      async ({ firmware, name, about, port }) =>
        secrets
          .ask({ firmware, name, about, port: port ?? null })
          .then(words, failed)
    ),
    appTool(
      "secrets",
      "The secrets kept for a firmware, by name (never what is in them), and which of them are for one board alone; and those its code reads that none is kept for yet.",
      { firmware },
      async ({ firmware }) => secrets.list(firmware).then(words, failed)
    ),
    appTool(
      "send_secrets",
      "Send a firmware's secrets to the board plugged in on a port, over USB, right after you flash it (and whenever one is kept or taken away): the board keeps them, across restarts and reflashes, and restarts to read those that changed. Only what changed is sent, and those the app no longer keeps are taken off it. The board's firmware must be built on Enclose's library 1.3.0 or later.",
      {
        firmware,
        port: z
          .string()
          .describe(
            "The port the board is plugged in on, as devices lists it."
          ),
      },
      async ({ firmware, port }) =>
        secrets.send(firmware, port).then(words, failed)
    ),
  ]
}

/** A change the model needs for a board to fit it and be used, and whether it is large. */
export type Fitting = { change: string; large: boolean }

/**
 * What the agent making a circuit board in detail in the background says how far it has
 * got with: which step of making it it is at now, which the user watches at the foot of
 * PCB mode. And what the model, which it leaves as it is, needs changed for the board.
 */
export function makingTools(
  say: (step: MakingStep) => void,
  fit: (fitting: Fitting) => void
): AppTool[] {
  return [
    appTool(
      "step",
      "Say which step of making the board you are at now, as kit/pcb.md sets them out: placing (its outline, holes and every part), connecting (every connection, still unrouted), routing, or checking (the checks it is ordered by, and putting right what they find). Call it as you begin each one, and again whenever you go back to an earlier one: to routing again after a check failed, say. The user sees the steps at the foot of PCB mode, with how long each has taken.",
      {
        step: z
          .enum(MAKING_STEPS as [MakingStep, ...MakingStep[]])
          .describe("The step you are beginning now."),
      },
      async ({ step }) => {
        say(step)
        return words(`The user sees that you are ${step} now.`)
      }
    ),
    appTool(
      "fit",
      "Say a change the model needs for the board to fit it and be used, which you leave to the conversation the board was asked for in: room round a connector for its plug to go in, and for its cable to come out and bend as its maker's drawing has it; an opening in the case moved or made larger; a post moved under a hole that moved. Call it once for each change. Once the board is done, that conversation makes the small changes and asks the user before making a large one.",
      {
        change: z
          .string()
          .describe(
            "The change, standing by itself: what is to change in the model, by how much (mm), and why, naming the connector or part it is for."
          ),
        large: z
          .boolean()
          .describe(
            "Whether it changes the thing much: its outer size, how it comes apart, where its parts go, how it looks. Moving or widening an opening, a post or a wall by a few millimetres is small."
          ),
      },
      async ({ change, large }) => {
        fit({ change: change.trim(), large })
        return words(
          large
            ? "Noted: the user will be asked about it once the board is done."
            : "Noted: it will be made once the board is done."
        )
      }
    ),
  ]
}

// --- the same tools, over HTTP --------------------------------------------------------

/** The versions of MCP this answers to, the one it would sooner speak first. */
const PROTOCOLS = ["2025-06-18", "2025-11-25", "2025-03-26", "2024-11-05"]
/** The most that is read of one request, in bytes: far more than any call to these is. */
const MOST = 4_000_000

type Message = {
  id?: number | string | null
  method?: string
  params?: {
    protocolVersion?: unknown
    name?: unknown
    arguments?: unknown
  } | null
}

/** What a tool says it takes, as MCP wants it said. */
function schemaOf(shape: z.ZodRawShape) {
  const schema: Record<string, unknown> = {
    ...z.toJSONSchema(z.object(shape)),
  }
  // which draft it is written in is no part of what a tool takes
  delete schema.$schema
  return schema
}

/**
 * The answer to one message put to a set of tools, as an MCP server gives it: nothing,
 * to one that wants no answer.
 */
export async function answerTo(
  name: string,
  tools: AppTool[],
  message: Message
): Promise<Record<string, unknown> | null> {
  const { id, method, params } = message
  if (id === undefined || id === null || typeof method !== "string") return null
  const result = (value: unknown) => ({ jsonrpc: "2.0", id, result: value })
  const error = (code: number, text: string) => ({
    jsonrpc: "2.0",
    id,
    error: { code, message: text },
  })
  switch (method) {
    case "initialize": {
      const wanted = params?.protocolVersion
      return result({
        protocolVersion:
          PROTOCOLS.find((version) => version === wanted) ?? PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name, version: "0.1.0" },
      })
    }
    case "ping":
      return result({})
    case "tools/list":
      return result({
        tools: tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: schemaOf(tool.shape),
        })),
      })
    case "tools/call": {
      const tool = tools.find((one) => one.name === params?.name)
      if (!tool) return error(-32602, `Unknown tool: ${String(params?.name)}`)
      const given = z.object(tool.shape).safeParse(params?.arguments ?? {})
      if (!given.success)
        return result(
          failed(
            `What was given is not what ${tool.name} takes:\n${z.prettifyError(given.error)}`
          )
        )
      return result(await tool.run(given.data as never).catch(failed))
    }
  }
  return error(-32601, `Method not found: ${method}`)
}

/** Tools being served: where each set is, and what stops serving them. */
export type Serving = { urls: Record<string, string>; stop: () => void }

/**
 * Serves sets of tools over HTTP, to this machine only, each for as long as it is wanted.
 * Where a set is, is known only to whoever was told: the address has a key in it that is
 * made for the occasion and gone with it.
 */
export class ToolServer {
  private server: http.Server | null = null
  private port: Promise<number> | null = null
  private served = new Map<string, Record<string, AppTool[]>>()

  private listen(): Promise<number> {
    this.port ??= new Promise<number>((resolve, reject) => {
      const server = http.createServer((request, response) => {
        void this.handle(request, response).catch(() => {
          if (!response.headersSent) response.writeHead(500)
          response.end()
        })
      })
      server.once("error", reject)
      server.listen(0, "127.0.0.1", () => {
        this.server = server
        resolve((server.address() as AddressInfo).port)
      })
    })
    return this.port
  }

  private async handle(
    request: http.IncomingMessage,
    response: http.ServerResponse
  ) {
    // /<key>/<set>
    const [, key, name] = (request.url ?? "").split("?")[0].split("/")
    const tools = this.served.get(key ?? "")?.[name ?? ""]
    // a page in a browser has no business here, whatever it was told
    const origin = request.headers.origin
    if (!tools || (origin !== undefined && origin !== "null")) {
      response.writeHead(tools ? 403 : 404).end()
      return
    }
    // there is nothing it has to say unasked, and nothing kept between one call and the next
    if (request.method !== "POST") {
      response.writeHead(405, { allow: "POST" }).end()
      return
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of request as AsyncIterable<Buffer>) {
      size += chunk.length
      if (size > MOST) {
        response.writeHead(413).end()
        return
      }
      chunks.push(chunk)
    }
    let asked: unknown
    try {
      asked = JSON.parse(Buffer.concat(chunks).toString("utf8"))
    } catch {
      response.writeHead(400).end()
      return
    }
    const several = Array.isArray(asked)
    const answers = (
      await Promise.all(
        (several ? (asked as Message[]) : [asked as Message]).map((message) =>
          answerTo(name, tools, message ?? {})
        )
      )
    ).filter((answer) => answer !== null)
    if (answers.length === 0) {
      response.writeHead(202).end()
      return
    }
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify(several ? answers : answers[0]))
  }

  /** Serve these sets of tools, each under its name, until told to stop. */
  async serve(sets: Record<string, AppTool[]>): Promise<Serving> {
    const port = await this.listen()
    const key = randomBytes(24).toString("base64url")
    this.served.set(key, sets)
    return {
      urls: Object.fromEntries(
        Object.keys(sets).map((name) => [
          name,
          `http://127.0.0.1:${port}/${key}/${name}`,
        ])
      ),
      stop: () => {
        this.served.delete(key)
      },
    }
  }

  close() {
    this.served.clear()
    this.server?.close()
    this.server = null
    this.port = null
  }
}
