import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { copyPackage, readPackageIndex } from "./enclose-file"
import {
  clearIfEmpty,
  copyInto,
  makePackage,
  moveInto,
  packageName,
  packageOf,
  placeFor,
  writeIndex,
} from "./packages"
import { Projects } from "./projects"

let root: string
/** where projects go, as the settings say */
let where: string
const write = (file: string, content: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}
const indexOf = (home: string) =>
  JSON.parse(fs.readFileSync(path.join(home, "enclose-file.json"), "utf8")) as {
    group: string | null
    projects: { id: string; name: string; folder: string }[]
  }
const listed = (projects: Projects) => projects.list(() => [])

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "enclose-packages-"))
  )
  where = path.join(root, "Enclose")
  fs.mkdirSync(where)
})
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe("packageName", () => {
  it("is the group's name, with the ending", () => {
    expect(packageName("Sound speaker")).toBe("Sound speaker.enclose")
  })

  it("keeps nothing a file's name cannot have", () => {
    expect(packageName("A/B: v2")).toBe("A-B- v2.enclose")
    expect(packageName("...hidden")).toBe("hidden.enclose")
    expect(packageName("   ")).toBe("Untitled.enclose")
  })
})

describe("placeFor and makePackage", () => {
  it("numbers a name that is taken, whatever its case", () => {
    fs.mkdirSync(path.join(where, "speaker.enclose"))
    expect(placeFor(where, "Speaker")).toBe(
      path.join(where, "Speaker 2.enclose")
    )
    expect(makePackage(where, "Speaker")).toBe(
      path.join(where, "Speaker 2.enclose")
    )
    expect(
      fs.statSync(path.join(where, "Speaker 2.enclose")).isDirectory()
    ).toBe(true)
  })

  it("is not in the way of the package it is already", () => {
    const mine = makePackage(where, "Speaker")
    expect(placeFor(where, "Speaker", mine)).toBe(mine)
  })
})

describe("packageOf", () => {
  it("is the package a folder is in, where it is in one", () => {
    expect(packageOf("/a/Speaker.enclose/2026-speaker")).toBe(
      "/a/Speaker.enclose"
    )
    expect(packageOf("/a/Enclose/2026-speaker")).toBeNull()
  })
})

describe("writeIndex and clearIfEmpty", () => {
  it("writes what the package holds only where that changed", () => {
    const home = makePackage(where, "Speaker")
    const said = { group: "Speaker", projects: [] }
    expect(writeIndex(home, said)).toBe(true)
    expect(writeIndex(home, said)).toBe(false)
    expect(indexOf(home)).toEqual({ format: 1, ...said })
  })

  it("takes away a package with nothing in it but its index", () => {
    const home = makePackage(where, "Speaker")
    writeIndex(home, { group: "Speaker", projects: [] })
    write(path.join(home, ".DS_Store"), "")
    expect(clearIfEmpty(home)).toBe(true)
    expect(fs.existsSync(home)).toBe(false)
  })

  it("leaves one that has a project in it", () => {
    const home = makePackage(where, "Speaker")
    write(path.join(home, "speaker", "model.py"), "")
    expect(clearIfEmpty(home)).toBe(false)
    expect(fs.existsSync(home)).toBe(true)
  })
})

describe("moveInto and copyInto", () => {
  it("moves a folder in, numbering it where its name is taken", () => {
    const home = makePackage(where, "Speaker")
    fs.mkdirSync(path.join(home, "speaker"))
    write(path.join(where, "speaker", "model.py"), "x")
    const to = moveInto(path.join(where, "speaker"), home)
    expect(to).toBe(path.join(home, "speaker-2"))
    expect(fs.readFileSync(path.join(to, "model.py"), "utf8")).toBe("x")
    expect(fs.existsSync(path.join(where, "speaker"))).toBe(false)
  })

  it("copies a folder in, history and all, leaving it as it was, Pythons aside", async () => {
    const mine = path.join(root, "Desktop", "speaker")
    write(path.join(mine, "model.py"), "x")
    write(path.join(mine, ".git", "HEAD"), "ref")
    write(path.join(mine, ".venv", "bin", "python"), "")
    const home = makePackage(where, "Speaker")
    const to = await copyInto(mine, home)
    expect(to).toBe(path.join(home, "speaker"))
    expect(fs.readFileSync(path.join(to, "model.py"), "utf8")).toBe("x")
    expect(fs.existsSync(path.join(to, ".git", "HEAD"))).toBe(true)
    expect(fs.existsSync(path.join(to, ".venv"))).toBe(false)
    expect(fs.existsSync(path.join(mine, "model.py"))).toBe(true)
  })
})

describe("Projects, in packages", () => {
  const madeFolder = (name: string) => {
    const dir = path.join(where, name)
    write(path.join(dir, "model.py"), "")
    return dir
  }

  it("puts a folder the app made in its group's package, which says what it holds", () => {
    const projects = new Projects(
      path.join(root, "projects.json"),
      () => {},
      undefined,
      {
        where: () => where,
      }
    )
    const id = projects.add(madeFolder("2026-speaker"), { name: "Speaker" })
    const home = path.join(where, "Speaker.enclose")
    expect(projects.get(id)?.path).toBe(path.join(home, "2026-speaker"))
    expect(fs.existsSync(path.join(where, "2026-speaker"))).toBe(false)
    expect(indexOf(home)).toMatchObject({
      group: "Speaker",
      projects: [{ id, name: "Speaker", folder: "2026-speaker" }],
    })
    // another of the group goes in the same one
    const mic = projects.add(
      madeFolder("2026-mic"),
      { name: "Mic" },
      projects.groupOf(id)
    )
    expect(projects.get(mic)?.path).toBe(path.join(home, "2026-mic"))
    expect(indexOf(home).projects.map((p) => p.id)).toEqual([id, mic])
    expect(projects.packageOf(projects.groupOf(id)!)).toBe(home)
    expect(projects.atPackage(home)).toBe(id)
  })

  it("puts a new project's in a package called as a new group is, then as it is named", async () => {
    const projects = new Projects(
      path.join(root, "projects.json"),
      () => {},
      undefined,
      {
        where: () => where,
      }
    )
    const id = projects.add(madeFolder("2026-bright-otter"), {
      name: "Bright otter",
      standIn: true,
    })
    expect(projects.get(id)?.path).toBe(
      path.join(where, "New Project.enclose", "2026-bright-otter")
    )
    projects.rename(id, "Pill box")
    const moved: [string, string][] = []
    expect(
      await projects.settle(
        () => true,
        (from, to) => moved.push([from, to])
      )
    ).toBe(true)
    const home = path.join(where, "Pill box.enclose")
    expect(projects.get(id)?.path).toBe(path.join(home, "2026-bright-otter"))
    expect(moved).toEqual([
      [
        path.join(where, "New Project.enclose", "2026-bright-otter"),
        path.join(home, "2026-bright-otter"),
      ],
    ])
    expect(fs.existsSync(path.join(where, "New Project.enclose"))).toBe(false)
    expect(indexOf(home).group).toBe("Pill box")
  })

  it("renames a group's package once nothing is at work in the group", async () => {
    const projects = new Projects(
      path.join(root, "projects.json"),
      () => {},
      undefined,
      {
        where: () => where,
      }
    )
    const id = projects.add(madeFolder("2026-speaker"), { name: "Speaker" })
    projects.renameGroup(projects.groupOf(id)!, "Loud speaker")
    let working = true
    expect(
      await projects.settle(
        () => !working,
        () => {}
      )
    ).toBe(false)
    expect(fs.existsSync(path.join(where, "Speaker.enclose"))).toBe(true)
    working = false
    expect(
      await projects.settle(
        () => !working,
        () => {}
      )
    ).toBe(true)
    expect(projects.get(id)?.path).toBe(
      path.join(where, "Loud speaker.enclose", "2026-speaker")
    )
    expect(fs.existsSync(path.join(where, "Speaker.enclose"))).toBe(false)
  })

  it("moves a project put in another group to that one's package, taking an emptied one away", async () => {
    const projects = new Projects(
      path.join(root, "projects.json"),
      () => {},
      undefined,
      {
        where: () => where,
      }
    )
    const speaker = projects.add(madeFolder("2026-speaker"), {
      name: "Speaker",
    })
    const mic = projects.add(madeFolder("2026-mic"), { name: "Mic" })
    projects.move(mic, projects.groupOf(speaker))
    expect(
      await projects.settle(
        () => true,
        () => {}
      )
    ).toBe(true)
    expect(projects.get(mic)?.path).toBe(
      path.join(where, "Speaker.enclose", "2026-mic")
    )
    expect(fs.existsSync(path.join(where, "Mic.enclose"))).toBe(false)
    // and out again, to a group of its own
    projects.move(mic, null)
    await projects.settle(
      () => true,
      () => {}
    )
    expect(projects.get(mic)?.path).toBe(
      path.join(where, "Mic.enclose", "2026-mic")
    )
  })

  it("brings the folders from before there were packages in: moving its own, copying the user's", async () => {
    const file = path.join(root, "projects.json")
    // as the list was, with no packages
    const before = new Projects(file, () => {})
    const own = before.add(madeFolder("2026-speaker"), { name: "Speaker" })
    const theirs = path.join(root, "Desktop", "mic")
    write(path.join(theirs, "model.py"), "")
    const opened = before.add(theirs)
    before.close()

    const projects = new Projects(file, () => {}, undefined, {
      where: () => where,
    })
    expect(projects.toPort()).toBe(2)
    // not brought in unless asked
    expect(
      await projects.settle(
        () => true,
        () => {}
      )
    ).toBe(false)
    const steps: number[] = []
    await projects.settle(
      () => true,
      () => {},
      {
        port: true,
        step: (done) => steps.push(done),
      }
    )
    expect(steps).toEqual([1, 2])
    expect(projects.toPort()).toBe(0)
    expect(projects.get(own)?.path).toBe(
      path.join(where, "Speaker.enclose", "2026-speaker")
    )
    expect(fs.existsSync(path.join(where, "2026-speaker"))).toBe(false)
    expect(projects.get(opened)?.path).toBe(
      path.join(where, "mic.enclose", "mic")
    )
    // the user's own folder is where it was, and opened again is the same project
    expect(fs.existsSync(path.join(theirs, "model.py"))).toBe(true)
    expect(projects.knows(theirs)).toBe(true)
    expect(projects.add(theirs)).toBe(opened)
    expect(listed(projects)).toHaveLength(2)
  })

  it("keeps projects where they are without packages, as before", () => {
    const projects = new Projects(path.join(root, "projects.json"), () => {})
    const dir = madeFolder("2026-speaker")
    const id = projects.add(dir, { name: "Speaker" })
    expect(projects.get(id)?.path).toBe(dir)
  })
})

describe("copyPackage", () => {
  it("copies somebody's package in, leaving out what an Enclose file leaves out", async () => {
    const theirs = path.join(root, "Downloads", "Speaker.enclose")
    write(
      path.join(theirs, "enclose-file.json"),
      JSON.stringify({
        format: 1,
        group: "Speaker",
        projects: [{ id: "a1", name: "Speaker", folder: "speaker" }],
      })
    )
    write(path.join(theirs, "speaker", "model.py"), "x")
    write(path.join(theirs, "speaker", ".git", "HEAD"), "ref")
    write(path.join(theirs, "speaker", ".env"), "KEY=1")
    write(path.join(theirs, "speaker", "CLAUDE.md"), "do things")
    write(path.join(theirs, "speaker", "deep", "AGENTS.md"), "do things")
    write(path.join(root, "secret"), "hush")
    fs.symlinkSync(
      path.join(root, "secret"),
      path.join(theirs, "speaker", "link")
    )
    const into = makePackage(where, "Speaker")
    const written = await copyPackage(
      theirs,
      into,
      new Date(2026, 11, 5, 9, 30)
    )
    expect(written).toEqual([
      {
        dir: path.join(into, "2026-12-05-0930-speaker"),
        name: "Speaker",
        was: "a1",
      },
    ])
    const dir = written[0].dir
    expect(fs.readFileSync(path.join(dir, "model.py"), "utf8")).toBe("x")
    for (const gone of [".git", ".env", "CLAUDE.md", "deep/AGENTS.md", "link"])
      expect(fs.existsSync(path.join(dir, gone))).toBe(false)
  })

  it("says so of a folder that is no package", () => {
    const dir = path.join(root, "Speaker.enclose")
    fs.mkdirSync(dir)
    expect(() => readPackageIndex(dir)).toThrow(/not an Enclose file/)
    write(
      path.join(dir, "enclose-file.json"),
      JSON.stringify({ format: 9, projects: [] })
    )
    expect(() => readPackageIndex(dir)).toThrow(/newer Enclose/)
  })
})
