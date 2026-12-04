import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { SharesState } from "../shared/api"
import { readEncloseFile } from "./enclose-file"
import { downloadShare, Sharing, viewFilesOf, type ShareDeps } from "./share"

let root: string
const write = (file: string, content: string | Buffer = "") => {
  const full = path.join(root, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}
const sha = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex")

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "share-test-")))
})
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

/** A speaker with a model built, and a mic with none. */
function speakerGroup() {
  write(
    "speaker/build/enclose.model.json",
    JSON.stringify({
      parts: [
        { id: "a", file: "body.glb", edges: "body.edges.bin" },
        { id: "b", file: "lid.glb" },
        // (not within the project: left out)
        { id: "c", file: "../../elsewhere.glb" },
        // (not there: left out)
        { id: "d", file: "gone.glb" },
      ],
    })
  )
  write("speaker/build/body.glb", "body")
  write("speaker/build/body.edges.bin", "edges")
  write("speaker/build/lid.glb", "lid")
  write("speaker/enclose.colors.json", "{}")
  write("speaker/model.py", "speaker")
  write("elsewhere.glb", "x")
  write("mic/model.py", "mic")
  return {
    name: "Sound speaker",
    projects: [
      {
        id: "aaa",
        name: "Sound speaker",
        path: path.join(root, "speaker"),
        manifest: path.join(root, "speaker/build/enclose.model.json"),
      },
      {
        id: "bbb",
        name: "Push-to-talk mic",
        path: path.join(root, "mic"),
        manifest: null,
      },
    ],
  }
}

describe("viewFilesOf", () => {
  it("is the manifest, what it names that is there within the project, and the colours", () => {
    const { projects } = speakerGroup()
    expect(viewFilesOf(projects[0].path, projects[0].manifest)).toEqual([
      "build/body.edges.bin",
      "build/body.glb",
      "build/enclose.model.json",
      "build/lid.glb",
      "enclose.colors.json",
    ])
    expect(viewFilesOf(projects[1].path, null)).toEqual([])
  })
})

/** Enclose Cloud, as far as sharing has to do with it. */
/** What the app says a share is (apps/cloud/src/share.ts). */
type Said = {
  group: { id: string; name: string }
  projects: {
    name: string
    model: string | null
    files: { path: string; hash: string }[]
  }[]
  file: { hash: string; size: number }[]
}

function fakeServer() {
  const kept = new Map<string, Buffer>()
  const shares = new Map<string, { id: string; body: Said }>()
  const calls: string[] = []
  const get = vi.fn(async (url: string, init: RequestInit = {}) => {
    const route = url.replace("http://cloud", "")
    const method = init.method ?? "GET"
    calls.push(`${method} ${route}`)
    const reply = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status })
    if (route === "/v1/backup/missing") {
      const { hashes } = JSON.parse(String(init.body)) as { hashes: string[] }
      return reply({ missing: hashes.filter((hash) => !kept.has(hash)) })
    }
    const file = /^\/v1\/backup\/files\/(\w+)$/.exec(route)
    if (file && method === "PUT") {
      const data = Buffer.from(init.body as Uint8Array)
      if (sha(data) !== file[1]) return reply({ code: "NOT_THAT_FILE" }, 400)
      kept.set(file[1], data)
      return reply({ size: data.length })
    }
    if (route === "/v1/shares" && method === "POST") {
      const body = JSON.parse(String(init.body)) as Said
      const used = [
        ...body.file.map((part) => part.hash),
        ...body.projects.flatMap((project) =>
          project.files.map((one) => one.hash)
        ),
      ]
      const missing = used.filter((hash) => !kept.has(hash))
      if (missing.length) return reply({ code: "MISSING", missing }, 409)
      const id = shares.get(body.group.id)?.id ?? "abcdefabcdef"
      shares.set(body.group.id, { id, body })
      return reply({ id, url: `http://cloud/p/${id}`, new: true })
    }
    if (route === "/v1/shares" && method === "GET")
      return reply({
        shares: [...shares].map(([group, { id }]) => ({
          id,
          url: `http://cloud/p/${id}`,
          group,
          at: 5,
          takenDown: false,
        })),
      })
    const one = /^\/v1\/shares\/(\w+)$/.exec(route)
    if (one && method === "DELETE") {
      for (const [group, share] of shares)
        if (share.id === one[1]) shares.delete(group)
      return reply({ freed: 1 })
    }
    return reply({}, 404)
  })
  return { kept, shares, calls, get: get as unknown as typeof fetch }
}

function sharing(
  server: ReturnType<typeof fakeServer>,
  more: Partial<ShareDeps> = {}
) {
  const told: SharesState[] = []
  const recorded: [string, Record<string, unknown>][] = []
  const group = speakerGroup()
  const made = new Sharing({
    server: "http://cloud",
    token: () => "token",
    get: server.get,
    group: (id) => (id === "g1" ? group : null),
    onChange: (state) => told.push(state),
    done: () => {},
    record: (event, properties) => recorded.push([event, properties]),
    ...more,
  })
  return { made, told, recorded }
}

describe("Sharing", () => {
  it("sends the group's Enclose file and what its page shows, then says what is shared", async () => {
    const server = fakeServer()
    const { made, told, recorded } = sharing(server)
    await made.publish("g1")

    const shared = server.shares.get("g1")!.body
    expect(shared.group).toEqual({ id: "g1", name: "Sound speaker" })
    expect(
      shared.projects.map((p: { name: string; model: string | null }) => [
        p.name,
        p.model,
      ])
    ).toEqual([
      ["Sound speaker", "build/enclose.model.json"],
      ["Push-to-talk mic", null],
    ])
    expect(
      shared.projects[0].files.map((one: { path: string }) => one.path)
    ).toContain("build/body.glb")
    // the file the server keeps is the group's Enclose file, whole
    const file = Buffer.concat(
      shared.file.map((part: { hash: string }) => server.kept.get(part.hash)!)
    )
    const at = path.join(root, "back.enclose")
    fs.writeFileSync(at, file)
    const opened = await readEncloseFile(at)
    expect(opened.index.group).toBe("Sound speaker")
    expect(opened.index.projects.map((one) => one.id)).toEqual(["aaa", "bbb"])

    expect(made.state.shares.g1).toMatchObject({
      id: "abcdefabcdef",
      url: "http://cloud/p/abcdefabcdef",
      takenDown: false,
    })
    expect(made.state.working).toBeNull()
    expect(told.some((state) => state.working?.stage === "uploading")).toBe(
      true
    )
    expect(recorded).toEqual([
      [
        "group shared",
        expect.objectContaining({
          outcome: "done",
          update: false,
          projects: 2,
        }),
      ],
    ])
  })

  it("sends nothing the server has already, published again", async () => {
    const server = fakeServer()
    const { made, recorded } = sharing(server)
    await made.publish("g1")
    const puts = () =>
      server.calls.filter((call) => call.startsWith("PUT")).length
    const before = puts()
    await made.publish("g1")
    // (the Enclose file comes out the same, as nothing changed)
    expect(puts()).toBe(before)
    expect(recorded[1]).toEqual([
      "group shared",
      expect.objectContaining({ outcome: "done", update: true }),
    ])
  })

  it("says what went wrong, and shares nothing, where the server is out of reach", async () => {
    const { made } = sharing(fakeServer(), {
      get: (async () => {
        throw new TypeError("fetch failed")
      }) as unknown as typeof fetch,
    })
    await made.publish("g1")
    expect(made.state.shares).toEqual({})
    expect(made.state.failed).toEqual({
      group: "g1",
      trouble:
        "Couldn't reach Enclose Cloud. Check your connection and try again.",
    })
  })

  it("is told what the account shares, and forgets it signed out", async () => {
    const server = fakeServer()
    await sharing(server).made.publish("g1")
    const { made } = sharing(server)
    await made.refresh()
    expect(Object.keys(made.state.shares)).toEqual(["g1"])
    made.signedOut()
    expect(made.state.shares).toEqual({})
  })

  it("stops sharing a group", async () => {
    const server = fakeServer()
    const { made, recorded } = sharing(server)
    await made.publish("g1")
    expect(await made.stop("g1")).toBeNull()
    expect(made.state.shares).toEqual({})
    expect(server.shares.size).toBe(0)
    expect(recorded.at(-1)).toEqual(["share stopped", { takenDown: false }])
  })
})

describe("downloadShare", () => {
  const answer = (response: Response) =>
    (async () => response) as unknown as typeof fetch

  it("keeps the file under its group's name", async () => {
    const got = await downloadShare(
      "http://cloud",
      "abcdefabcdef",
      answer(
        new Response("packed", {
          headers: {
            "content-disposition": `attachment; filename="Sound speaker.enclose"; filename*=UTF-8''Sound%20speaker.enclose`,
          },
        })
      )
    )
    expect(path.basename(got.file)).toBe("Sound speaker.enclose")
    expect(fs.readFileSync(got.file, "utf8")).toBe("packed")
    fs.rmSync(got.scratch, { recursive: true })
  })

  it("keeps no name that would take it elsewhere", async () => {
    const got = await downloadShare(
      "http://cloud",
      "abcdefabcdef",
      answer(
        new Response("packed", {
          headers: {
            "content-disposition": `attachment; filename*=UTF-8''..%2F..%2Fx.sh`,
          },
        })
      )
    )
    expect(path.basename(got.file)).toBe("abcdefabcdef.enclose")
    fs.rmSync(got.scratch, { recursive: true })
  })

  it.each([
    [410, /taken down/],
    [404, /no longer shared/],
    [500, /couldn't give it/],
  ])("says why, answered %s", async (status, said) => {
    await expect(
      downloadShare(
        "http://cloud",
        "abcdefabcdef",
        answer(new Response("{}", { status }))
      )
    ).rejects.toThrow(said)
  })
})
