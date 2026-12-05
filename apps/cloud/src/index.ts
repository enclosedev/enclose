// Enclose's server: accounts (Better Auth's own routes under /api/auth, the page the app
// signs in through, and what the app is told of the account signed in to), projects
// backed up (src/backup.ts), and projects shared (src/share.ts), with their pages.
//
// (Nothing but the handler is exported from here: the Workers runtime takes each thing
// this module exports for something it answers requests with, and will not start
// otherwise.)
import { onThisMachine, STORAGE_LIMIT, type AccountReply } from "./account"
import { authFor, providersOf } from "./auth"
import { backedUp, backup, usedBy } from "./backup"
import { find, shared, shares, takeDownKey } from "./share"
import { goneSharePage, sharePage, takeDownPage } from "./share-page"
import { tidy } from "./tidy"
import { SITE, signInPage, signedInPage } from "./page"
import { isPerson } from "./turnstile"
import { moved } from "./moved"

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  })

/**
 * The session the app sends its token for: only so (Authorization: Bearer), not by the
 * cookie the sign-in page leaves in the browser, which another page could send along.
 */
async function appSession(env: Env, request: Request) {
  const authorization = request.headers.get("authorization") ?? ""
  if (!authorization.startsWith("Bearer ")) return null
  const { auth } = await authFor(env)
  return auth.api.getSession({ headers: new Headers({ authorization }) })
}

/** Turnstile's script, and the frame its check runs in, where the page has the widget. */
const TURNSTILE = "https://challenges.cloudflare.com"

/** A page, its own script and style let run by a nonce alone (and Turnstile's, where said). */
function html(
  made: (nonce: string) => string,
  turnstile = false,
  status = 200,
  /** it draws a model (src/share-page.ts): what three.js makes of a model's pictures, as blobs */
  viewer = false
): Response {
  const nonce = crypto.randomUUID().replaceAll("-", "")
  const scripts = turnstile ? ` ${TURNSTILE}` : ""
  const frames = turnstile ? `; frame-src ${TURNSTILE}` : ""
  const drawn = viewer ? " blob: data:" : ""
  const images = viewer ? "; img-src 'self' blob: data:" : ""
  return new Response(made(nonce), {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'${scripts}; style-src 'nonce-${nonce}'; font-src 'self'; connect-src 'self'${drawn}${frames}${images}; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  })
}

function page(env: Env): Response {
  const sitekey = env.TURNSTILE_SITEKEY || null
  return html(
    (nonce) => signInPage(nonce, sitekey, providersOf(env)),
    Boolean(sitekey)
  )
}

/**
 * What Better Auth answers that Enclose does not use, and that is not let through: what
 * would send an email no person asked for on the sign-in page (Turnstile guards that one),
 * passwords, and what would reach the provider's tokens (none are kept, src/auth.ts).
 */
function unused(path: string): boolean {
  const route = path.slice("/api/auth".length)
  if (route.startsWith("/email-otp/"))
    return route !== "/email-otp/send-verification-otp"
  return /password|^\/sign-up\/|^\/sign-in\/email$|verify-email|verification-email|change-email|access-token|refresh-token|link-social|unlink-account/.test(
    route
  )
}

export default {
  // once a day: what has run out, gone (src/tidy.ts)
  async scheduled(_controller, env): Promise<void> {
    await tidy(env)
  },

  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)

    // (asked at the server's address before this one: see src/moved.ts)
    const elsewhere = moved(env, request)
    if (elsewhere) return elsewhere

    if (url.pathname.startsWith("/api/auth/") && unused(url.pathname))
      return json({ message: "Not found." }, 404)

    // (Better Auth is made only for a request it answers, and that waits on it to the
    // end: what it begins as it is made, a request over before then would leave hanging,
    // and every request after it waiting on that)
    // (a code is emailed only for a person: see src/turnstile.ts)
    if (
      url.pathname === "/api/auth/email-otp/send-verification-otp" &&
      !(await isPerson(env, request))
    )
      return json(
        {
          code: "NOT_A_PERSON",
          message:
            "We couldn't tell you're a person. Reload the page and try again.",
        },
        403
      )

    // A button in a report on Slack, clicked: its link has opened already, and nothing
    // else is done for it here. Answered only so that Slack shows no warning by it.
    if (url.pathname === "/slack/actions" && request.method === "POST")
      return new Response(null, { status: 200 })

    if (url.pathname.startsWith("/api/auth/")) {
      const { auth, sending } = await authFor(env)
      const response = await auth.handler(request)
      // (Better Auth says a code went that did not: the page is told it didn't)
      if (sending.failed)
        return json(
          {
            code: "CODE_NOT_SENT",
            message:
              "We couldn't send the code. Check the email and try again in a moment.",
          },
          502
        )
      return response
    }

    // (and the same page, back from Google or Apple)
    if (
      (url.pathname === "/sign-in" || url.pathname === "/sign-in/done") &&
      request.method === "GET"
    )
      return page(env)

    if (url.pathname.startsWith("/v1/backup/")) {
      const session = await appSession(env, request)
      if (!session) return json({ message: "Not signed in." }, 401)
      return backup(request, env, url.pathname, session.user.id)
    }

    if (
      url.pathname === "/v1/shares" ||
      url.pathname.startsWith("/v1/shares/")
    ) {
      const session = await appSession(env, request)
      if (!session) return json({ message: "Not signed in." }, 401)
      return shares(request, env, url.pathname, session.user.id)
    }

    // a share's page, and what it is made of
    const share = /^\/p\/([a-z0-9]{12})(?:\/(.*))?$/.exec(url.pathname)
    if (share) {
      const [, id, rest = ""] = share
      if (!rest && request.method === "GET") {
        const found = await find(env, id)
        if (found.state !== "shared")
          return html(
            (nonce) => goneSharePage(nonce, found.state === "taken-down"),
            false,
            found.state === "taken-down" ? 410 : 404
          )
        return html(
          (nonce) =>
            sharePage(nonce, {
              id,
              name: found.row.name,
              bytes: found.row.bytes,
              projects: found.about.projects.map(({ name, model }) => ({
                name,
                model,
              })),
            }),
          false,
          200,
          true
        )
      }
      const answered = await shared(request, env, id, rest, url)
      if (answered) return answered
      // (the link a report comes with, to take it down: asking first)
      if (rest === "take-down" && request.method === "GET") {
        const found = await find(env, id)
        const key = await takeDownKey(env, id)
        return html((nonce) =>
          takeDownPage(
            nonce,
            {
              id,
              name: found.state === "none" ? "" : found.row.name,
              takenDown: found.state === "taken-down",
            },
            key
          )
        )
      }
      return json({ message: "Not found." }, 404)
    }

    if (url.pathname === "/v1/account" && request.method === "GET") {
      const session = await appSession(env, request)
      if (!session) return json({ message: "Not signed in." }, 401)
      const { user } = session
      const [used, backed] = await Promise.all([
        usedBy(env, user.id),
        backedUp(env, user.id),
      ])
      const reply: AccountReply = {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image ?? null,
        },
        storage: { used, limit: STORAGE_LIMIT },
        backup: backed,
      }
      return json(reply)
    }

    // (where the app sends the browser, once it has the sign-in)
    if (url.pathname === "/signed-in" && request.method === "GET")
      return html(signedInPage)

    // (the server people use sends its visitors to the site; one run on your own machine
    // says what it is)
    if (url.pathname === "/")
      return onThisMachine(env)
        ? new Response(
            "Enclose's account server, running on this machine. The app run from a checkout signs in here.\n",
            { headers: { "content-type": "text/plain; charset=utf-8" } }
          )
        : Response.redirect(SITE, 302)

    return json({ message: "Not found." }, 404)
  },
} satisfies ExportedHandler<Env>
