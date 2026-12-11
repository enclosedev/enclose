// Sharing a group of projects, as the app does it: its files sent as a backup's are, then
// what the share is; the page, the download and the files the page shows, for anybody
// with the link; publishing again; and a share stopped, reported or taken down.
import { env } from "cloudflare:test"
import { exports } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"

import { outbox } from "../src/email"
import {
  NEW_SHARES_A_DAY,
  REPORTS_A_DAY,
  fileNameOf,
  reportMessage,
  takeDownKey,
} from "../src/share"

const BASE = "http://localhost:8787"
const PAGE = { origin: BASE, "content-type": "application/json" }

let from = ""
beforeEach(() => {
  from = `10.3.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`
})

const call = (path: string, init?: RequestInit) => {
  const request = new Request(`${BASE}${path}`, init)
  request.headers.set("cf-connecting-ip", from)
  return exports.default.fetch(request)
}

async function signedIn(email: string): Promise<string> {
  await call("/api/auth/email-otp/send-verification-otp", {
    method: "POST",
    headers: PAGE,
    body: JSON.stringify({ email, type: "sign-in" }),
  })
  const response = await call("/api/auth/sign-in/email-otp", {
    method: "POST",
    headers: PAGE,
    body: JSON.stringify({ email, otp: outbox.get(email) }),
  })
  return ((await response.json()) as { token: string }).token
}

const as = (token: string, more: Record<string, string> = {}) => ({
  authorization: `Bearer ${token}`,
  ...more,
})

async function hashOf(text: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  )
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
}

const send = async (token: string, text: string) => {
  const hash = await hashOf(text)
  const response = await call(`/v1/backup/files/${hash}`, {
    method: "PUT",
    headers: as(token, {
      "content-length": String(new TextEncoder().encode(text).length),
    }),
    body: text,
  })
  expect(response.status).toBe(200)
  return { hash, size: text.length }
}

const used = async (token: string) =>
  (
    (await (await call("/v1/account", { headers: as(token) })).json()) as {
      storage: { used: number }
    }
  ).storage.used

const userOf = async (token: string) =>
  (
    (await (await call("/v1/account", { headers: as(token) })).json()) as {
      user: { id: string }
    }
  ).user.id

type Part = { hash: string; size: number }

/** The speaker's group as the app shares it: its file in parts, and a model to show. */
const speaker = (
  parts: Part[],
  shown: Part & { path: string },
  group = "g1",
  name = "Sound speaker"
) => ({
  group: { id: group, name },
  projects: [
    {
      id: "a0c15a913a8a",
      name: "Sound speaker",
      model: "build/enclose.model.json",
      files: [shown],
    },
    { id: "f6cbe3bcc59a", name: "Push-to-talk mic", model: null, files: [] },
  ],
  file: parts,
})

const share = (token: string, body: unknown) =>
  call("/v1/shares", {
    method: "POST",
    headers: as(token, { "content-type": "application/json" }),
    body: JSON.stringify(body),
  })

type Made = { id: string; url: string; new: boolean }

/** How many times a share's file was downloaded, as the admin page counts them. */
const downloads = async (id: string) =>
  (await env.DB.prepare(
    `select count(*) as n from "share_download" where "shareId" = ?`
  )
    .bind(id)
    .first<{ n: number }>())!.n
/** How many downloads are of shares no longer there: kept, tied to none. */
const untied = async () =>
  (await env.DB.prepare(
    `select count(*) as n from "share_download" where "shareId" is null`
  ).first<{ n: number }>())!.n

describe("sharing a group", () => {
  it("is done only by an account signed in", async () => {
    expect((await call("/v1/shares")).status).toBe(401)
    expect((await share("nobody", {})).status).toBe(401)
  })

  it("is a page anybody can open, the group's file to download, and what the page shows", async () => {
    const token = await signedIn("shares@example.com")
    const one = await send(token, "first part of the file|")
    const two = await send(token, "and the second")
    const model = await send(token, '{"parts":[]}')
    const shown = { path: "build/enclose.model.json", ...model }

    const response = await share(token, speaker([one, two], shown))
    expect(response.status).toBe(200)
    const made = (await response.json()) as Made
    expect(made.new).toBe(true)
    expect(made.id).toMatch(/^[a-z0-9]{12}$/)
    expect(made.url).toBe(`${BASE}/p/${made.id}`)

    const page = await call(`/p/${made.id}`)
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain(`<h1 class="unseen">Sound speaker</h1>`)
    expect(html).toContain(`enclose://add/${made.id}`)
    expect(html).toContain("Push-to-talk mic")

    const about = await (await call(`/p/${made.id}/share.json`)).json()
    expect(about).toMatchObject({
      id: made.id,
      name: "Sound speaker",
      bytes: one.size + two.size,
      projects: [
        { name: "Sound speaker", model: "build/enclose.model.json" },
        { name: "Push-to-talk mic", model: null, files: [] },
      ],
    })

    const download = await call(`/p/${made.id}/download`)
    expect(download.status).toBe(200)
    expect(download.headers.get("content-length")).toBe(
      String(one.size + two.size)
    )
    expect(download.headers.get("content-disposition")).toContain(
      "Sound%20speaker.enclose"
    )
    expect(await download.text()).toBe("first part of the file|and the second")

    expect(await (await call(`/p/${made.id}/files/${model.hash}`)).text()).toBe(
      '{"parts":[]}'
    )
    // (a part of the file is had whole, by the download, not one by one)
    expect((await call(`/p/${made.id}/files/${one.hash}`)).status).toBe(404)

    // The download was counted, when it was and nothing more; the page, its JSON and
    // the files it shows are not downloads.
    expect(await downloads(made.id)).toBe(1)
    const counted = await env.DB.prepare(
      `select * from "share_download" where "shareId" = ?`
    )
      .bind(made.id)
      .first()
    expect(Object.keys(counted!).sort()).toEqual(["at", "shareId"])
    await (await call(`/p/${made.id}/download`)).arrayBuffer()
    expect(await downloads(made.id)).toBe(2)
  })

  it("draws its model from its files, by each project's place and the file's path", async () => {
    const token = await signedIn("viewing@example.com")
    const part = await send(token, "the file")
    const model = await send(token, '{"parts":[]}')
    const made = (await (
      await share(
        token,
        speaker([part], { path: "build/enclose.model.json", ...model })
      )
    ).json()) as Made

    const page = await call(`/p/${made.id}`)
    const html = await page.text()
    // the viewer, run by the page's own nonce, which may load what a model's file holds
    const policy = page.headers.get("content-security-policy")!
    const nonce = /'nonce-([0-9a-f]+)'/.exec(policy)![1]
    expect(html).toContain(
      `<script nonce="${nonce}" src="/viewer/share-viewer.js"></script>`
    )
    expect(policy).toContain("connect-src 'self' blob: data:")
    // each project to pick, with its model's manifest
    expect(html).toContain(
      'data-index="0" data-model="build/enclose.model.json"'
    )
    expect(html).toContain('data-index="1" data-model=""')
    // and a way to sign in on the site, back to the page
    expect(html).toContain(`/sign-in?then=%2Fp%2F${made.id}`)

    const file = await call(`/p/${made.id}/view/0/build/enclose.model.json`)
    expect(file.status).toBe(200)
    expect(file.headers.get("etag")).toBe(`"${model.hash}"`)
    expect(await file.text()).toBe('{"parts":[]}')
    // (nothing that isn't one of a project's files, nor of a project there isn't)
    for (const path of [
      "view/0/build/other.glb",
      "view/1/build/enclose.model.json",
      "view/7/build/enclose.model.json",
      "view/0/%E0%A4%A",
    ])
      expect((await call(`/p/${made.id}/${path}`)).status).toBe(404)
  })

  it("is not made of files that aren't kept yet, nor shown till it is", async () => {
    const token = await signedIn("early@example.com")
    const kept = await send(token, "kept")
    const notYet = { hash: await hashOf("not yet"), size: 7 }
    const response = await share(
      token,
      speaker([kept, notYet], { path: "m.json", ...kept })
    )
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      code: "MISSING",
      missing: [notYet.hash],
    })
    const listed = (await (
      await call("/v1/shares", { headers: as(token) })
    ).json()) as { shares: unknown[] }
    expect(listed.shares).toEqual([])

    await send(token, "not yet")
    const made = (await (
      await share(token, speaker([kept, notYet], { path: "m.json", ...kept }))
    ).json()) as Made
    // (the share made the first time, said now)
    expect(made.new).toBe(false)
    expect((await call(`/p/${made.id}`)).status).toBe(200)
  })

  it("keeps its link as it is published again, and lets go of what it no longer uses", async () => {
    const token = await signedIn("publishes@example.com")
    const user = await userOf(token)
    const first = await send(token, "version one")
    const model = await send(token, "model")
    const shown = { path: "build/enclose.model.json", ...model }
    const made = (await (
      await share(token, speaker([first], shown))
    ).json()) as Made

    const second = await send(token, "version two!")
    const again = (await (
      await share(token, speaker([second], shown, "g1", "Speaker v2"))
    ).json()) as Made
    expect(again).toEqual({ ...made, new: false })
    expect(await (await call(`/p/${made.id}/download`)).text()).toBe(
      "version two!"
    )
    expect(await (await call(`/p/${made.id}`)).text()).toContain(
      `<h1 class="unseen">Speaker v2</h1>`
    )
    // the first version's file is gone, and its room given back
    expect(await env.FILES.get(`u/${user}/files/${first.hash}`)).toBeNull()
    expect(await used(token)).toBe(second.size + model.size)
  })

  it("keeps what it uses when the projects backed up stop using it", async () => {
    const token = await signedIn("both@example.com")
    const user = await userOf(token)
    const model = await send(token, "both use this")
    const part = await send(token, "the file")
    await call("/v1/backup/snapshots", {
      method: "POST",
      headers: as(token, { "content-type": "application/json" }),
      body: JSON.stringify({
        project: { id: "a0c15a913a8a", name: "Sound speaker" },
        files: [{ path: "build/enclose.model.json", ...model }],
      }),
    })
    const made = (await (
      await share(
        token,
        speaker([part], { path: "build/enclose.model.json", ...model })
      )
    ).json()) as Made

    // taken off Enclose Cloud as a backup: the share still has it
    await call("/v1/backup/remove", {
      method: "POST",
      headers: as(token, { "content-type": "application/json" }),
      body: JSON.stringify({ projects: ["a0c15a913a8a"] }),
    })
    expect(await env.FILES.get(`u/${user}/files/${model.hash}`)).not.toBeNull()
    expect((await call(`/p/${made.id}/files/${model.hash}`)).status).toBe(200)
  })

  it("is listed for its account, and stopped by it alone, freeing what only it used", async () => {
    const token = await signedIn("stops@example.com")
    const other = await signedIn("someone-else@example.com")
    const part = await send(token, "the file")
    const model = await send(token, "the model")
    const made = (await (
      await share(token, speaker([part], { path: "m.json", ...model }))
    ).json()) as Made

    const listed = (await (
      await call("/v1/shares", { headers: as(token) })
    ).json()) as { shares: unknown[] }
    expect(listed.shares).toEqual([
      {
        id: made.id,
        url: made.url,
        group: "g1",
        name: "Sound speaker",
        bytes: part.size,
        at: expect.any(Number),
        takenDown: false,
      },
    ])
    const otherList = (await (
      await call("/v1/shares", { headers: as(other) })
    ).json()) as { shares: unknown[] }
    expect(otherList.shares).toEqual([])

    await (await call(`/p/${made.id}/download`)).arrayBuffer()
    expect(await downloads(made.id)).toBe(1)
    const before = await untied()

    const stop = (token: string) =>
      call(`/v1/shares/${made.id}`, { method: "DELETE", headers: as(token) })
    expect((await stop(other)).status).toBe(404)
    const stopped = await stop(token)
    expect(await stopped.json()).toEqual({ freed: part.size + model.size })
    expect(await used(token)).toBe(0)
    expect((await call(`/p/${made.id}`)).status).toBe(404)
    expect((await call(`/p/${made.id}/download`)).status).toBe(404)
    // (its download kept all the same, tied to nothing)
    expect(await downloads(made.id)).toBe(0)
    expect(await untied()).toBe(before + 1)
  })

  it("can be made only so many times a day", async () => {
    const token = await signedIn("spams@example.com")
    const part = await send(token, "x")
    const shown = { path: "m.json", ...part }
    for (let n = 0; n < NEW_SHARES_A_DAY; n++)
      expect((await share(token, speaker([part], shown, `g${n}`))).status).toBe(
        200
      )
    const over = await share(token, speaker([part], shown, "one-more"))
    expect(over.status).toBe(429)
    // (publishing one again is not making one)
    expect((await share(token, speaker([part], shown, "g0"))).status).toBe(200)
  })

  it("is nothing at an address that was never given", async () => {
    expect((await call("/p/aaaaaaaaaaaa")).status).toBe(404)
    expect((await call("/p/aaaaaaaaaaaa/download")).status).toBe(404)
    expect(await downloads("aaaaaaaaaaaa")).toBe(0)
    expect((await call("/p/not-an-id")).status).toBe(404)
  })

  it("is called after its group, downloaded", () => {
    expect(fileNameOf("Sound speaker")).toBe("Sound speaker.enclose")
    expect(fileNameOf('a/b:c"d')).toBe("a b c d.enclose")
    expect(fileNameOf("  ")).toBe("Shared.enclose")
  })
})

describe("a share reported", () => {
  const report = (id: string, reason = "It's not theirs") =>
    call(`/p/${id}/report`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason, contact: "" }),
    })

  it("is kept to be looked at, so many a day", async () => {
    const token = await signedIn("reported@example.com")
    const part = await send(token, "reported")
    const made = (await (
      await share(token, speaker([part], { path: "m.json", ...part }))
    ).json()) as Made
    expect((await report(made.id, " ")).status).toBe(400)
    for (let n = 0; n < REPORTS_A_DAY + 3; n++)
      expect((await report(made.id)).status).toBe(200)
    const kept = await env.DB.prepare(
      `select count(*) as n from "share_report" where "shareId" = ?`
    )
      .bind(made.id)
      .first<{ n: number }>()
    expect(kept?.n).toBe(REPORTS_A_DAY)
  })

  it("is taken down with the report's key alone, for good", async () => {
    const token = await signedIn("taken-down@example.com")
    const user = await userOf(token)
    const part = await send(token, "taken")
    const body = speaker([part], { path: "m.json", ...part })
    const made = (await (await share(token, body)).json()) as Made

    const wrong = await call(`/p/${made.id}/take-down?key=${"0".repeat(64)}`, {
      method: "POST",
    })
    expect(wrong.status).toBe(403)
    const key = await takeDownKey(env, made.id)
    // (opened, it only asks: Slack opens links to show them)
    const asked = await call(`/p/${made.id}/take-down?key=${key}`)
    expect(asked.status).toBe(200)
    expect(await asked.text()).toContain("Take down Sound speaker?")
    expect((await call(`/p/${made.id}`)).status).toBe(200)

    const down = await call(`/p/${made.id}/take-down?key=${key}`, {
      method: "POST",
    })
    expect(down.status).toBe(200)
    const page = await call(`/p/${made.id}`)
    expect(page.status).toBe(410)
    expect(await page.text()).toContain("This was taken down")
    expect((await call(`/p/${made.id}/download`)).status).toBe(410)
    expect(await downloads(made.id)).toBe(0)
    expect(await env.FILES.get(`u/${user}/files/${part.hash}`)).toBeNull()

    const again = await share(token, body)
    expect(again.status).toBe(403)
    expect(await again.json()).toMatchObject({ code: "TAKEN_DOWN" })
    const listed = (await (
      await call("/v1/shares", { headers: as(token) })
    ).json()) as { shares: { takenDown: boolean }[] }
    expect(listed.shares).toMatchObject([{ id: made.id, takenDown: true }])
  })
})

describe("an account deleted", () => {
  it("takes its shares with it", async () => {
    const token = await signedIn("leaves@example.com")
    const part = await send(token, "leaving")
    const made = (await (
      await share(token, speaker([part], { path: "m.json", ...part }))
    ).json()) as Made
    await (await call(`/p/${made.id}/download`)).arrayBuffer()
    expect(await downloads(made.id)).toBe(1)
    const before = await untied()
    const deleted = await call("/api/auth/delete-user", {
      method: "POST",
      headers: as(token, { "content-type": "application/json" }),
      body: "{}",
    })
    expect(deleted.status).toBe(200)
    expect((await call(`/p/${made.id}`)).status).toBe(404)
    expect(await downloads(made.id)).toBe(0)
    expect(await untied()).toBe(before + 1)
  })
})

describe("a report, told to Slack", () => {
  const report = {
    url: "https://enclose.cloud/p/abcdefabcdef",
    takeDown: "https://enclose.cloud/p/abcdefabcdef/take-down?key=k",
    name: "Speaker <b>|x",
    projects: ["Speaker <b>|x", "Mic"],
    bytes: 75 * 1024 ** 2,
    createdAt: 0,
    updatedAt: 0,
    owner: null,
    reason: "Not mine\n<!channel> & more",
    contact: null,
    today: 2,
    at: 0,
  }

  it("says what is reported, whose it is and why, with a way to take it down", () => {
    const said = JSON.stringify(reportMessage(report))
    expect(said).toContain(
      "<https://enclose.cloud/p/abcdefabcdef|Speaker &lt;b&gt;¦x>"
    )
    expect(said).toContain("2 projects: Speaker &lt;b&gt;|x, Mic · 75 MB")
    expect(said).toContain("_An account since deleted_")
    expect(said).toContain("_No email given_")
    expect(said).toContain("Report 2 of today")
    expect(said).toContain(report.takeDown)
  })

  it("answers its buttons' clicks, doing nothing more", async () => {
    const answered = await call("/slack/actions", {
      method: "POST",
      body: "payload=%7B%7D",
    })
    expect(answered.status).toBe(200)
  })

  it("mentions nobody, whatever a report says", () => {
    const said = JSON.stringify(reportMessage(report))
    expect(said).not.toContain("<!channel>")
    expect(said).toContain(">Not mine\\n>&lt;!channel&gt; &amp; more")
  })
})
