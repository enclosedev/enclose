// Projects shared from the app, a group of them at a time: a page anybody with its link
// may open, with the group's Enclose file to download (or to add to the app, by an
// enclose://add link), and what the page shows of each model. Sharing again is
// publishing an update: the link stays the same, and shows the group as it is now.
//
// The app sends what a share is made of as it backs a project up (src/backup.ts): each
// file once, under its SHA-256, as the account's own, counted against its room. The
// Enclose file goes in parts no bigger than a request takes, joined again as it is
// downloaded. Then it says what the share is:
//
//   POST   /v1/shares            { group, projects, file } -> { id, url, new }
//   GET    /v1/shares            -> { shares }        the account's, to keep the app's in step
//   DELETE /v1/shares/<id>       -> { freed }         no longer shared, and what only it used gone
//
// And anybody, with the link:
//
//   GET  /p/<id>                 the page
//   GET  /p/<id>/share.json      the group, and the files the page shows of each model
//   GET  /p/<id>/download        the group's Enclose file (when, counted: share_download)
//   GET  /p/<id>/files/<hash>    one of the files the page shows (and only those)
//   POST /p/<id>/report          { reason, contact } -> told to Enclose, on Slack
//
// A share reported can be taken down from the link the report comes with
// (/p/<id>/take-down?key=…, a key only the server can make): the page then says so, and
// its files go, as when its owner stops sharing it. It cannot be shared again.
import { z } from "zod"

import { FILE_LIMIT, onThisMachine } from "./account"
import { secretOf } from "./auth"
import {
  HASH,
  HASHES_AT_ONCE,
  OTHER_BODY,
  ProjectPath,
  bodyOf,
  collect,
  fileKey,
  json,
  kept,
  refuse,
} from "./backup"

/** How big a share's JSON may be: its files' paths and hashes, for each model. */
const SHARE_BODY = 2 * 1024 ** 2
/** How many new shares an account may make in a day: against spam, not against sharing. */
export const NEW_SHARES_A_DAY = 20
/** How many reports of one share are taken in a day: past them, Slack hears no more. */
export const REPORTS_A_DAY = 10
const DAY = 24 * 60 * 60 * 1000
/** What a share's address is made of: lower case and digits, 12 of them. */
const ID = /^[a-z0-9]{12}$/

const Name = z.string().trim().min(1).max(200)
const Hash = z.string().regex(HASH)

const Shared = z.object({
  group: z.object({ id: z.string().min(1).max(200), name: Name }),
  projects: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        name: Name,
        /** its model's manifest, within the project, where it has one built */
        model: ProjectPath.nullable(),
        /** what the page shows of it: the manifest, and the files it names */
        files: z
          .array(
            z.object({
              path: ProjectPath,
              hash: Hash,
              size: z.number().int().min(0).max(FILE_LIMIT),
            })
          )
          .max(5000),
      })
    )
    .min(1)
    .max(50),
  /** the group's Enclose file, in parts, in order */
  file: z
    .array(
      z.object({ hash: Hash, size: z.number().int().min(1).max(FILE_LIMIT) })
    )
    .min(1)
    .max(100),
})
type Shared = z.infer<typeof Shared>

const Report = z.object({
  reason: z.string().trim().min(1).max(1000),
  contact: z.string().trim().max(200).optional(),
})

type Row = {
  id: string
  userId: string
  groupId: string
  name: string
  about: string
  bytes: number
  createdAt: number
  updatedAt: number
  takenDown: number | null
}

const urlOf = (env: Env, id: string) => `${env.BASE_URL}/p/${id}`

function newId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
  // (36 goes into 252 seven times: past it, a byte would favour the first letters)
  const out: string[] = []
  while (out.length < 12)
    for (const byte of crypto.getRandomValues(new Uint8Array(16)))
      if (byte < 252 && out.length < 12) out.push(alphabet[byte % 36])
  return out.join("")
}

/** The hashes a share uses: its Enclose file's parts, and what the page shows. */
function hashesOf(shared: Shared): string[] {
  return [
    ...new Set([
      ...shared.file.map((part) => part.hash),
      ...shared.projects.flatMap((project) =>
        project.files.map((file) => file.hash)
      ),
    ]),
  ]
}

/** A share's files, no longer kept for it: and gone, where nothing else uses them. */
async function letGo(
  env: Env,
  share: string,
  user: string,
  hashes?: string[]
): Promise<number> {
  const { results } = await env.DB.prepare(
    `select "hash" from "share_file" where "shareId" = ?1 and (?2 is null or "hash" not in (select value from json_each(?2)))`
  )
    .bind(share, hashes ? JSON.stringify(hashes) : null)
    .all<{ hash: string }>()
  const dropped = results.map((row) => row.hash)
  for (let at = 0; at < dropped.length; at += HASHES_AT_ONCE)
    await env.DB.prepare(
      `delete from "share_file" where "shareId" = ? and "hash" in (select value from json_each(?))`
    )
      .bind(share, JSON.stringify(dropped.slice(at, at + HASHES_AT_ONCE)))
      .run()
  return collect(env, user, Number.POSITIVE_INFINITY, dropped)
}

/** A request under /v1/shares, from the account signed in as `user`. */
export async function shares(
  request: Request,
  env: Env,
  path: string,
  user: string
): Promise<Response> {
  if (path === "/v1/shares" && request.method === "POST") {
    const asked = Shared.safeParse(await bodyOf(request, SHARE_BODY))
    if (!asked.success)
      return refuse(400, "BAD_REQUEST", "That isn't a group of projects.")
    const shared = asked.data
    const now = Date.now()
    let row = await env.DB.prepare(
      `select * from "share" where "userId" = ? and "groupId" = ?`
    )
      .bind(user, shared.group.id)
      .first<Row>()
    if (row?.takenDown)
      return refuse(
        403,
        "TAKEN_DOWN",
        "This group was taken down, and can't be shared again."
      )
    const made = !row
    if (!row) {
      const { count } = (await env.DB.prepare(
        `select count(*) as count from "share" where "userId" = ? and "createdAt" > ?`
      )
        .bind(user, now - DAY)
        .first<{ count: number }>())!
      if (count >= NEW_SHARES_A_DAY)
        return refuse(
          429,
          "TOO_MANY_SHARES",
          "You've shared a lot today. Try again tomorrow."
        )
      // (made before its files are looked for, to say it uses them: shown to nobody
      // until it says what it is)
      const id = newId()
      await env.DB.prepare(
        `insert into "share" ("id", "userId", "groupId", "name", "about", "bytes", "createdAt", "updatedAt") values (?, ?, ?, ?, '', 0, ?, ?)`
      )
        .bind(id, user, shared.group.id, shared.group.name, now, now)
        .run()
      row = (await env.DB.prepare(`select * from "share" where "id" = ?`)
        .bind(id)
        .first<Row>())!
    }
    // Which files it uses, said before they are looked for, as a snapshot does: a
    // project taken off Enclose Cloud meanwhile then leaves them be.
    const hashes = hashesOf(shared)
    for (let at = 0; at < hashes.length; at += HASHES_AT_ONCE)
      await env.DB.prepare(
        `insert or ignore into "share_file" ("shareId", "userId", "hash") select ?, ?, value from json_each(?)`
      )
        .bind(
          row.id,
          user,
          JSON.stringify(hashes.slice(at, at + HASHES_AT_ONCE))
        )
        .run()
    const have = await kept(env, user, hashes)
    const missing = hashes.filter((hash) => !have.has(hash))
    if (missing.length)
      return refuse(409, "MISSING", "Some of those files aren't kept yet.", {
        missing,
      })
    const about = JSON.stringify({
      projects: shared.projects.map(({ name, model, files }) => ({
        name,
        model,
        files,
      })),
      file: shared.file,
    })
    const bytes = shared.file.reduce((sum, part) => sum + part.size, 0)
    await env.DB.prepare(
      `update "share" set "name" = ?, "about" = ?, "bytes" = ?, "updatedAt" = ? where "id" = ?`
    )
      .bind(shared.group.name, about, bytes, now, row.id)
      .run()
    // what the share was made of before, and is not now
    await letGo(env, row.id, user, hashes)
    return json({ id: row.id, url: urlOf(env, row.id), new: made })
  }

  if (path === "/v1/shares" && request.method === "GET") {
    const { results } = await env.DB.prepare(
      `select "id", "groupId", "name", "bytes", "updatedAt", "takenDown" from "share" where "userId" = ? and ("about" != '' or "takenDown" is not null) order by "updatedAt" desc`
    )
      .bind(user)
      .all<Omit<Row, "userId" | "about" | "createdAt">>()
    return json({
      shares: results.map((row) => ({
        id: row.id,
        url: urlOf(env, row.id),
        group: row.groupId,
        name: row.name,
        bytes: row.bytes,
        at: row.updatedAt,
        takenDown: row.takenDown !== null,
      })),
    })
  }

  const one = /^\/v1\/shares\/([a-z0-9]{12})$/.exec(path)
  if (one && request.method === "DELETE") {
    const row = await env.DB.prepare(
      `select "id" from "share" where "id" = ? and "userId" = ?`
    )
      .bind(one[1], user)
      .first<{ id: string }>()
    if (!row) return refuse(404, "NOT_FOUND", "That isn't shared.")
    const freed = await letGo(env, row.id, user)
    await env.DB.batch([
      env.DB.prepare(`delete from "share_report" where "shareId" = ?`).bind(
        row.id
      ),
      // (its downloads kept, tied to nothing: still counted in the totals)
      env.DB.prepare(
        `update "share_download" set "shareId" = null where "shareId" = ?`
      ).bind(row.id),
      env.DB.prepare(`delete from "share" where "id" = ?`).bind(row.id),
    ])
    return json({ freed })
  }

  return refuse(404, "NOT_FOUND", "Not found.")
}

// --- what anybody with the link is given ---------------------------------------------

/** A share as the page has it: what it is, or that it was taken down (or is not there). */
export type Found =
  | { state: "shared"; row: Row; about: About }
  | { state: "taken-down"; row: Row }
  | { state: "none" }

/** What a share is made of, as it is kept: its projects (but what they are known by), and its file. */
type About = {
  projects: Omit<Shared["projects"][number], "id">[]
  file: Shared["file"]
}

export async function find(env: Env, id: string): Promise<Found> {
  if (!ID.test(id)) return { state: "none" }
  const row = await env.DB.prepare(`select * from "share" where "id" = ?`)
    .bind(id)
    .first<Row>()
  if (!row || (!row.about && !row.takenDown)) return { state: "none" }
  if (row.takenDown) return { state: "taken-down", row }
  return { state: "shared", row, about: JSON.parse(row.about) as About }
}

/** What a share's Enclose file is called, downloaded. */
export function fileNameOf(name: string): string {
  const plain = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim()
  return `${plain || "Shared"}.enclose`
}

/** The key that takes a share down: only the server can make it. */
export async function takeDownKey(env: Env, id: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secretOf(env)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`take-down:${id}`)
  )
  return [...new Uint8Array(signed)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
}

/** Whether a key is the one that takes this share down (compared in the same time, whatever it is). */
async function rightKey(env: Env, id: string, key: string): Promise<boolean> {
  const right = await takeDownKey(env, id)
  if (key.length !== right.length) return false
  let differ = 0
  for (let i = 0; i < right.length; i++)
    differ |= right.charCodeAt(i) ^ key.charCodeAt(i)
  return differ === 0
}

/** Take a share down: the page says so, and its files go where nothing else uses them. */
export async function takeDown(env: Env, row: Row): Promise<void> {
  await env.DB.prepare(
    `update "share" set "takenDown" = ?, "about" = '' where "id" = ?`
  )
    .bind(Date.now(), row.id)
    .run()
  await letGo(env, row.id, row.userId)
}

/**
 * A request under /p/<id>/, past the page itself, from anybody: a share's JSON, its file,
 * the files its page shows, a report, or taking it down. Null where it is none of those.
 */
export async function shared(
  request: Request,
  env: Env,
  id: string,
  rest: string,
  url: URL
): Promise<Response | null> {
  const found = await find(env, id)

  if (rest === "take-down") {
    if (found.state === "none")
      return refuse(404, "NOT_FOUND", "There's nothing shared here.")
    const key = url.searchParams.get("key") ?? ""
    if (!(await rightKey(env, id, key)))
      return refuse(403, "WRONG_KEY", "That isn't the key to take it down.")
    if (request.method === "POST") {
      if (found.state === "shared") await takeDown(env, found.row)
      return json({ takenDown: true })
    }
    return null // (the page asks first: src/index.ts)
  }

  if (found.state === "taken-down")
    return refuse(410, "TAKEN_DOWN", "This was taken down.")
  if (found.state === "none")
    return refuse(404, "NOT_FOUND", "There's nothing shared here.")
  const { row, about } = found

  if (rest === "share.json" && request.method === "GET")
    return Response.json(
      {
        id: row.id,
        name: row.name,
        bytes: row.bytes,
        at: row.updatedAt,
        projects: about.projects,
      },
      { headers: { "cache-control": "no-cache" } }
    )

  if (rest === "download" && request.method === "GET") {
    // (when, and nothing of who: to count them by, on Enclose's own admin page)
    await env.DB.prepare(
      `insert into "share_download" ("shareId", "at") values (?, ?)`
    )
      .bind(row.id, Date.now())
      .run()
    const { readable, writable } = new FixedLengthStream(row.bytes)
    const owner = row.userId
    // (each part in turn, as it is read: the whole is never held at once)
    void (async () => {
      try {
        for (const part of about.file) {
          const one = await env.FILES.get(fileKey(owner, part.hash))
          if (!one) throw new Error(`a part of ${row.id} is gone`)
          await one.body.pipeTo(writable, { preventClose: true })
        }
        await writable.close()
      } catch (error) {
        await writable.abort(error).catch(() => {})
      }
    })()
    const name = fileNameOf(row.name)
    return new Response(readable, {
      headers: {
        "content-type": "application/x-enclose-project",
        // (said by the stream as it is sent, and here for whoever reads the headers first)
        "content-length": String(row.bytes),
        "content-disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "cache-control": "no-cache",
      },
    })
  }

  // A file its page draws a project's model from, by the project's place in the share
  // and the file's path in the project, as the manifest names them: so that the app's
  // own code reads them as it reads them from the project's folder.
  const viewed = /^view\/(\d{1,4})\/(.+)$/.exec(rest)
  if (viewed && request.method === "GET") {
    let path = ""
    try {
      path = decodeURIComponent(viewed[2])
    } catch {
      // (not a path any file has)
    }
    const one = about.projects[Number(viewed[1])]?.files.find(
      (file) => file.path === path
    )
    const kept = one && (await env.FILES.get(fileKey(row.userId, one.hash)))
    if (!kept) return refuse(404, "NOT_FOUND", "That isn't shared.")
    return new Response(kept.body, {
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(kept.size),
        etag: `"${one.hash}"`,
        // (a path's file changes as the share is updated: asked again after a while)
        "cache-control": "public, max-age=60",
      },
    })
  }

  const file = /^files\/([0-9a-f]{64})$/.exec(rest)
  if (file && request.method === "GET") {
    const shows = about.projects.some((project) =>
      project.files.some((one) => one.hash === file[1])
    )
    const kept = shows && (await env.FILES.get(fileKey(row.userId, file[1])))
    if (!kept) return refuse(404, "NOT_FOUND", "That isn't shared.")
    return new Response(kept.body, {
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(kept.size),
        // (what is under a hash never changes; a share taken down is gone within the hour)
        "cache-control": "public, max-age=3600",
      },
    })
  }

  if (rest === "report" && request.method === "POST") {
    const asked = Report.safeParse(await bodyOf(request, OTHER_BODY))
    if (!asked.success)
      return refuse(400, "BAD_REQUEST", "Say what's wrong with it.")
    const { count } = (await env.DB.prepare(
      `select count(*) as count from "share_report" where "shareId" = ? and "createdAt" > ?`
    )
      .bind(row.id, Date.now() - DAY)
      .first<{ count: number }>())!
    // (told already, many times today: thanked all the same)
    if (count >= REPORTS_A_DAY) return json({ reported: true })
    const { reason, contact } = asked.data
    await env.DB.prepare(
      `insert into "share_report" ("id", "shareId", "reason", "contact", "createdAt") values (?, ?, ?, ?, ?)`
    )
      .bind(crypto.randomUUID(), row.id, reason, contact || null, Date.now())
      .run()
    const owner = await env.DB.prepare(
      `select "email" from "user" where "id" = ?`
    )
      .bind(row.userId)
      .first<{ email: string }>()
    await tell(env, {
      url: urlOf(env, row.id),
      takeDown: `${urlOf(env, row.id)}/take-down?key=${await takeDownKey(env, row.id)}`,
      name: row.name,
      projects: about.projects.map((project) => project.name),
      bytes: row.bytes,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      owner: owner?.email ?? null,
      reason,
      contact: contact || null,
      today: count + 1,
      at: Date.now(),
    })
    return json({ reported: true })
  }

  return null
}

/** What a report says, for Enclose's Slack channel. */
export type Reported = {
  /** The share's page. */
  url: string
  /** The page that takes it down (asking first). */
  takeDown: string
  name: string
  projects: string[]
  bytes: number
  /** When it was first shared, and last updated, ms. */
  createdAt: number
  updatedAt: number
  /** Whose it is: null, the account deleted since. */
  owner: string | null
  reason: string
  contact: string | null
  /** This report among today's for it: 1 for the first. */
  today: number
  at: number
}

/** Slack's mrkdwn, said as is. */
const plain = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** A time as Slack shows it, in the reader's own zone; as UTC where it can't. */
const slackTime = (at: number, format: string) =>
  `<!date^${Math.floor(at / 1000)}^${format}|${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC>`

const sizeOf = (bytes: number) => {
  const mb = bytes / 1024 ** 2
  return mb < 1
    ? "under 1 MB"
    : `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

/**
 * A report, as a Slack message (Block Kit): what was reported and whose it is, why,
 * from whom, and buttons to look at it and to take it down. `text` is what a
 * notification says.
 */
export function reportMessage(report: Reported) {
  const { name, projects } = report
  const link = `<${report.url}|${plain(name).replace(/\|/g, "¦")}>`
  const what =
    projects.length === 1 && projects[0] === name
      ? "1 project"
      : `${projects.length} projects: ${projects.map(plain).join(", ")}`
  const quoted = plain(report.reason.trim())
    .split("\n")
    .map((line) => `>${line}`)
    .join("\n")
  return {
    text: `Shared page reported: ${name}`,
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: "🚩 Shared page reported",
          emoji: true,
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${link}*\n${what} · ${sizeOf(report.bytes)}`,
        },
      },
      {
        type: "section",
        fields: [
          {
            type: "mrkdwn",
            text: `*Shared by*\n${report.owner ? plain(report.owner) : "_An account since deleted_"}`,
          },
          {
            type: "mrkdwn",
            text: `*Reported by*\n${report.contact ? plain(report.contact) : "_No email given_"}`,
          },
          {
            type: "mrkdwn",
            text: `*Shared*\n${slackTime(report.createdAt, "{date_short_pretty} at {time}")}`,
          },
          {
            type: "mrkdwn",
            text: `*Last updated*\n${slackTime(report.updatedAt, "{date_short_pretty} at {time}")}`,
          },
        ],
      },
      { type: "section", text: { type: "mrkdwn", text: `*Why*\n${quoted}` } },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "Open page" },
            url: report.url,
          },
          {
            type: "button",
            text: { type: "plain_text", text: "Take it down…" },
            style: "danger",
            url: report.takeDown,
          },
        ],
      },
      {
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: `${report.today === 1 ? "First report today" : `Report ${report.today} of today`} · ${slackTime(report.at, "{date_short_pretty} at {time}")} · Taking it down asks first`,
          },
        ],
      },
      { type: "divider" },
    ],
  }
}

/** A share reported, told to Enclose's Slack channel, with the link that takes it down. */
async function tell(env: Env, report: Reported) {
  if (!env.SLACK_WEBHOOK_URL) {
    if (onThisMachine(env))
      console.log(
        `[report] ${report.name} (${report.url}), by ${report.owner}: ${report.reason}\n  take it down: ${report.takeDown}`
      )
    return
  }
  try {
    await fetch(env.SLACK_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(reportMessage(report)),
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    // (kept in the database all the same, to be looked at there)
  }
}
