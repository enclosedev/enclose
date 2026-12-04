import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import type { ConversationSummary, Project } from "../shared/api"
import { LINKS_FILE } from "../shared/map-format"
import { mapOf, relink } from "./map"

let root: string
const write = (file: string, content: unknown) => {
  const full = path.join(root, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(
    full,
    typeof content === "string" ? content : JSON.stringify(content)
  )
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "enclose-map-"))
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const conversation = (
  id: string,
  version: number,
  given: Partial<ConversationSummary> = {}
) => ({ id, version, name: null, main: version === 1, ...given })
const project = (
  id: string,
  group: string,
  given: Partial<Project> = {}
): Project =>
  ({
    id,
    path: path.join(root, id),
    name: id.charAt(0).toUpperCase() + id.slice(1),
    manifest: null,
    conversations: [],
    group: { id: group, name: "AI Speaker", pinned: false, addedAt: 0 },
    ...given,
  }) as Project

describe("mapOf", () => {
  it("maps a project's group, each as the version its folder holds, with its boards, firmware and links", () => {
    write("speaker/model.json", { title: "Smart speaker" })
    write("speaker/pcb/main.circuit.tsx", "")
    write("speaker/pcb/main.board.json", { name: "Main board", revision: "B" })
    write("speaker/firmware/main/firmware.json", {
      version: "1.2.0",
      board: { file: "pcb/main.circuit.tsx", chip: "U1", revision: "A" },
    })
    write("speaker/firmware/main/build/build.json", {
      ok: true,
      version: "1.2.1-dev+abc",
      revision: "A",
    })
    write("speaker/firmware/main/releases/1.2.0/manifest.json", {
      version: "1.2.0",
      sourceHash: "3f2a9c1b6d0e4a7f",
    })
    write("speaker/firmware/main/src/main.cpp", "int main() {}\n")
    write("speaker/firmware/main/build/flashed.json", {
      flashes: [
        { at: "a", ok: true, port: "p", version: "1.1.0" },
        { at: "b", ok: true, port: "p", version: "1.2.1-dev+aaa" },
        { at: "c", ok: true, port: "p", version: "1.2.0" },
        // (a draft of an earlier release is not this one's)
        { at: "d", ok: true, port: "p", version: "1.1.1-dev+abc" },
      ],
    })
    write("speaker/firmware/main/flags.json", {
      flags: [
        {
          id: "pull-ups",
          title: "Add I2C pull-ups",
          why: "The sensor may drop out in the cold.",
          severity: "risky",
          board: "2 resistors",
          firmware: null,
          decision: null,
          done: false,
        },
      ],
    })
    write(`speaker/${LINKS_FILE}`, {
      links: [
        {
          project: "Old mic name",
          id: "mic",
          why: "FFC into J3",
          here: "main",
        },
        { project: "Lamp", why: "Not of this group" },
      ],
    })
    write("mic/pcb/mic.circuit.tsx", "")
    const projects = [
      project("speaker", "g", {
        manifest: "model.json",
        conversations: [
          conversation("one", 1),
          conversation("six", 6),
        ] as ConversationSummary[],
      }),
      project("mic", "g", {
        conversations: [conversation("only", 1)] as ConversationSummary[],
      }),
      project("lamp", "other"),
      project("gone", "g", { missing: true }),
    ]
    const map = mapOf("speaker", projects, (id) =>
      id === "speaker" ? "six" : null
    )
    expect(map?.group).toBe("AI Speaker")
    expect(map?.projects.map((one) => one.id)).toEqual(["speaker", "mic"])
    const [speaker, mic] = map!.projects
    expect(speaker).toMatchObject({
      here: true,
      version: "V6",
      model: "Smart speaker",
      boards: [{ id: "main", name: "Main board", revision: "B" }],
      firmware: [
        {
          name: "main",
          version: "1.2.0",
          released: true,
          // which release each code is, by the first of its hash
          built: { "3f2a9c1b": "1.2.0" },
          board: "main",
          builtFor: "A",
          build: { ok: true, version: "1.2.1-dev+abc" },
          // what the board runs, the release last written to one, and this draft
          flashed: { version: "1.1.1-dev+abc", at: "d" },
          flashedRelease: { version: "1.2.0", at: "c" },
          flashedDraft: { version: "1.2.1-dev+aaa", at: "b" },
          undecided: 1,
        },
      ],
      links: [
        { to: "mic", via: null, why: "FFC into J3", here: "main", there: null },
      ],
    })
    // a folder that is none's yet holds the main version, and no manifest no model
    expect(mic).toMatchObject({
      here: false,
      version: "V1",
      model: null,
    })
    // what was written to a board while the folder was another conversation's is known
    // of it still: read from the folder as that one left it
    write("kept/files/firmware/main/build/flashed.json", {
      flashes: [{ at: "e", ok: true, port: "p", version: "1.2.0" }],
    })
    expect(
      mapOf("speaker", projects, null, (id) =>
        id === "speaker" ? [path.join(root, "kept/files")] : []
      )?.projects[0].firmware[0]
    ).toMatchObject({
      flashed: { version: "1.2.0", at: "e" },
      flashedRelease: { version: "1.2.0", at: "e" },
    })
    // and with versions off, there are none to tell apart
    expect(
      mapOf("speaker", projects, null)?.projects.map((one) => one.version)
    ).toEqual([null, null])
  })

  it("has no group to name for a project alone, and nothing for one not there", () => {
    const alone = [project("speaker", "g")]
    expect(mapOf("speaker", alone, null)?.group).toBeNull()
    expect(mapOf("nothing", alone, null)).toBeNull()
  })
})

describe("relink", () => {
  const link = {
    project: "Mic",
    id: "mic",
    via: "wire" as const,
    why: "FFC into J3",
    here: "main",
    there: "mic",
  }

  it("writes down how two projects connect, and takes it back", () => {
    expect(relink(root, link, "put")).toMatch(/FFC into J3/)
    const read = () =>
      JSON.parse(fs.readFileSync(path.join(root, LINKS_FILE), "utf8")) as {
        links: unknown[]
      }
    expect(read().links).toEqual([link])
    relink(root, { ...link, why: "Ribbon into J3" }, "put")
    expect(read().links).toEqual([{ ...link, why: "Ribbon into J3" }])
    relink(root, { ...link, here: null, there: null }, "taken")
    expect(read().links).toEqual([])
    expect(relink(root, link, "taken")).toMatch(/Nothing here/)
  })

  it("will not write down a link that says too much", () => {
    expect(() =>
      relink(root, { ...link, why: "a b c d e f g h i j k l m n o p" }, "put")
    ).toThrow(/14 words/)
  })
})
