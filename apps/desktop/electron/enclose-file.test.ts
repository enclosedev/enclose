import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import zlib from "node:zlib"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { tar } from "./archive"
import {
  leftOut,
  packGroup,
  readEncloseFile,
  readIndex,
  relink,
  writeProjects,
} from "./enclose-file"

let root: string
const write = (file: string, content = "") => {
  const full = path.join(root, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}
const filesUnder = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(dir, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join("/")
    )
    .sort()

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "enclose-test-"))
  )
})
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe("leftOut", () => {
  it.each([
    ".git",
    ".venv",
    "__pycache__",
    ".pio",
    "node_modules",
    ".env",
    ".env.local",
    // what an agent takes for its own instructions or settings
    ".claude",
    "CLAUDE.md",
    "claude.md",
    "CLAUDE.local.md",
    ".mcp.json",
    ".codex",
    "AGENTS.md",
    "AGENTS.override.md",
    ".grok",
    "GROK.md",
    ".opencode",
    "opencode.json",
    "opencode.jsonc",
    ".agents",
  ])("leaves %s out", (name) => {
    expect(leftOut(name)).toBe(true)
  })

  it.each([
    "model.py",
    "build",
    "main.glb",
    "firmware.bin",
    "settings.json",
    "README.md",
    ".environment",
    "agents.py",
  ])("keeps %s", (name) => {
    expect(leftOut(name)).toBe(false)
  })
})

describe("packGroup and readEncloseFile", () => {
  const speaker = () => {
    write("speaker/model.py", "speaker")
    write("speaker/build/enclose.model.json", "{}")
    write("speaker/build/base.glb", "glb")
    write("speaker/.git/HEAD", "ref")
    write("speaker/.env", "SECRET=1")
    write("speaker/.claude/settings.local.json", "{}")
    write("speaker/.claude/CLAUDE.md", "notes")
    write("speaker/firmware/talk/.pio/build/x.o", "o")
    write("speaker/firmware/talk/src/main.cpp", "cpp")
    write("mic/model.py", "mic")
    write("mic/__pycache__/model.pyc", "pyc")
    return [
      { id: "aaa", name: "Sound speaker", path: path.join(root, "speaker") },
      { id: "bbb", name: "Push-to-talk mic", path: path.join(root, "mic") },
    ]
  }

  it("gives back each project's files, under what the group and each was called", async () => {
    const file = path.join(root, "Sound speaker.enclose")
    const packed = await packGroup("Sound speaker", speaker(), file)
    expect(packed.files).toBe(5)
    expect(packed.bytes).toBe(fs.statSync(file).size)
    expect(fs.existsSync(`${file}.part`)).toBe(false)

    const opened = await readEncloseFile(file)
    expect(opened.index).toEqual({
      format: 1,
      group: "Sound speaker",
      projects: [
        { id: "aaa", name: "Sound speaker", folder: "sound-speaker" },
        { id: "bbb", name: "Push-to-talk mic", folder: "push-to-talk-mic" },
      ],
    })
    const paths = (folder: string) =>
      opened.files.get(folder)!.map((one) => one.path)
    expect(paths("sound-speaker")).toEqual([
      "build/base.glb",
      "build/enclose.model.json",
      "firmware/talk/src/main.cpp",
      "model.py",
    ])
    expect(paths("push-to-talk-mic")).toEqual(["model.py"])
    expect(opened.files.get("sound-speaker")![3].data.toString()).toBe(
      "speaker"
    )
  })

  it("gives two projects called alike folders of their own", async () => {
    write("a/model.py", "a")
    write("b/model.py", "b")
    const file = path.join(root, "x.enclose")
    await packGroup(
      null,
      [
        { id: "1", name: "Lamp", path: path.join(root, "a") },
        { id: "2", name: "lamp", path: path.join(root, "b") },
      ],
      file
    )
    const opened = await readEncloseFile(file)
    expect(opened.index.group).toBeNull()
    expect(opened.index.projects.map((one) => one.folder)).toEqual([
      "lamp",
      "lamp-2",
    ])
  })

  it("says a file that is not one is not", async () => {
    const file = path.join(root, "not.enclose")
    fs.writeFileSync(file, "hello")
    await expect(readEncloseFile(file)).rejects.toThrow(/not an Enclose file/)
  })

  it("says a file of a later kind needs a newer app", async () => {
    const said = Buffer.from(
      JSON.stringify({ format: 2, group: null, projects: [] })
    )
    const file = path.join(root, "later.enclose")
    fs.writeFileSync(
      file,
      zlib.brotliCompressSync(tar([{ path: "enclose-file.json", data: said }]))
    )
    await expect(readEncloseFile(file)).rejects.toThrow(/newer Enclose/)
  })
})

describe("readIndex", () => {
  const one = { id: "a", name: "Lamp", folder: "lamp" }
  it.each([
    ["nothing", null],
    ["no projects", { format: 1, projects: [] }],
    ["a later format", { format: 2, projects: [one] }],
    [
      "a folder that climbs out",
      { format: 1, projects: [{ ...one, folder: ".." }] },
    ],
    [
      "a folder in a folder",
      { format: 1, projects: [{ ...one, folder: "a/b" }] },
    ],
    ["two in one folder", { format: 1, projects: [one, { ...one, id: "b" }] }],
    [
      "a project with no name",
      { format: 1, projects: [{ ...one, name: " " }] },
    ],
  ])("refuses %s", (_, written) => {
    expect(readIndex(written)).toBeNull()
  })
})

describe("writeProjects", () => {
  it("makes each project a new folder, without anything an agent takes for its own, however deep", () => {
    const into = path.join(root, "Enclose")
    fs.mkdirSync(into)
    const written = writeProjects(
      {
        index: {
          format: 1,
          group: "Sound speaker",
          projects: [
            { id: "aaa", name: "Sound speaker", folder: "sound-speaker" },
            { id: "bbb", name: "Push-to-talk mic", folder: "mic" },
          ],
        },
        files: new Map([
          [
            "sound-speaker",
            [
              { path: "model.py", data: Buffer.from("m") },
              { path: ".mcp.json", data: Buffer.from("{}") },
              { path: ".claude/commands/build.md", data: Buffer.from("x") },
              { path: "firmware/talk/AGENTS.md", data: Buffer.from("x") },
              { path: "pcb/deep/er/CLAUDE.md", data: Buffer.from("x") },
              { path: ".opencode/plugin/run.js", data: Buffer.from("x") },
              { path: "pcb/main.circuit.tsx", data: Buffer.from("c") },
            ],
          ],
          ["mic", [{ path: "model.py", data: Buffer.from("n") }]],
        ]),
      },
      into,
      new Date(2026, 11, 4, 9, 5)
    )
    expect(
      written.map(({ dir, name, was }) => [path.basename(dir), name, was])
    ).toEqual([
      ["2026-12-04-0905-sound-speaker", "Sound speaker", "aaa"],
      ["2026-12-04-0905-push-to-talk-mic", "Push-to-talk mic", "bbb"],
    ])
    expect(filesUnder(written[0].dir)).toEqual([
      "model.py",
      "pcb/main.circuit.tsx",
    ])
    expect(filesUnder(written[1].dir)).toEqual(["model.py"])
  })

  it("leaves nothing behind where a file cannot be written", () => {
    const into = path.join(root, "Enclose")
    fs.mkdirSync(into)
    expect(() =>
      writeProjects(
        {
          index: {
            format: 1,
            group: null,
            projects: [{ id: "a", name: "Lamp", folder: "lamp" }],
          },
          // (as no archive that reads gives: untar refuses such a name)
          files: new Map([
            ["lamp", [{ path: "../outside", data: Buffer.from("x") }]],
          ]),
        },
        into
      )
    ).toThrow(/not a place/)
    expect(fs.readdirSync(into)).toEqual([])
    expect(fs.existsSync(path.join(root, "outside"))).toBe(false)
  })
})

describe("relink", () => {
  it("points each link at the id its project has now, and keeps the rest as it was", () => {
    write(
      "mic/enclose.links.json",
      JSON.stringify({
        links: [
          {
            project: "Sound speaker",
            id: "aaa",
            via: "radio",
            why: "ESP-NOW",
            here: "main",
            there: "main",
            extra: 1,
          },
          {
            project: "Somebody else's",
            id: "zzz",
            via: "wire",
            why: "a cable",
          },
          {
            project: null,
            id: null,
            via: "wire",
            why: "ribbon",
            here: "a",
            there: "b",
          },
        ],
        note: "kept",
      })
    )
    write("speaker/model.py", "no links")
    relink(
      [path.join(root, "mic"), path.join(root, "speaker")],
      new Map([
        ["aaa", "new-speaker"],
        ["bbb", "new-mic"],
      ])
    )
    const after = JSON.parse(
      fs.readFileSync(path.join(root, "mic/enclose.links.json"), "utf8")
    )
    expect(after.links.map((link: { id: string | null }) => link.id)).toEqual([
      "new-speaker",
      "zzz",
      null,
    ])
    expect(after.links[0].extra).toBe(1)
    expect(after.note).toBe("kept")
  })
})
