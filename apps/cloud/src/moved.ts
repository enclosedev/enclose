// The server's address before this one (cloud.enclose.dev, where the app signed in up to
// v0.0.25, and the first share links pointed): still answered, as the app installed
// then still asks it.
//
// A page asked for there is sent on to the same page here, as what it does in the
// browser (Turnstile, Google's and Apple's sign-in, the cookies they leave) holds on one
// address alone, BASE_URL's. What the app asks for itself (/api/auth, /v1) is answered
// where it is asked: its requests carry the session's token, which a browser's fetch
// drops on the way to another address.
import { onThisMachine } from "./account"

/** Where a page asked for at another address than the server's is sent: null if it is not. */
export function moved(env: Env, request: Request): Response | null {
  if (onThisMachine(env)) return null
  if (request.method !== "GET" && request.method !== "HEAD") return null
  const url = new URL(request.url)
  const home = new URL(env.BASE_URL)
  if (url.host === home.host) return null
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/v1/"))
    return null
  return Response.redirect(`${home.origin}${url.pathname}${url.search}`, 301)
}
