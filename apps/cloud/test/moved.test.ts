// The server's address before this one: its pages sent on to the same page here, what the
// app asks for itself answered where it is asked (src/moved.ts).
import { describe, expect, it } from "vitest"

import { moved } from "../src/moved"

const SERVER = { BASE_URL: "https://enclose.cloud" } as unknown as Env
const LOCAL = { BASE_URL: "http://localhost:8787" } as unknown as Env

const at = (url: string, method = "GET") => new Request(url, { method })

describe("moved", () => {
  it("sends a page asked for at the old address on to the same page here", () => {
    const answer = moved(
      SERVER,
      at("https://cloud.enclose.dev/p/abcdefabcdef?x=1")
    )
    expect(answer?.status).toBe(301)
    expect(answer?.headers.get("location")).toBe(
      "https://enclose.cloud/p/abcdefabcdef?x=1"
    )
    expect(
      moved(
        SERVER,
        at("https://cloud.enclose.dev/sign-in?state=s", "HEAD")
      )?.headers.get("location")
    ).toBe("https://enclose.cloud/sign-in?state=s")
  })

  it("answers what the app asks for itself where it is asked", () => {
    for (const url of [
      "https://cloud.enclose.dev/v1/account",
      "https://cloud.enclose.dev/api/auth/electron/token",
    ])
      expect(moved(SERVER, at(url))).toBeNull()
    expect(
      moved(SERVER, at("https://cloud.enclose.dev/slack/actions", "POST"))
    ).toBeNull()
  })

  it("leaves the server's own address, and one run on your own machine, alone", () => {
    expect(moved(SERVER, at("https://enclose.cloud/p/abcdefabcdef"))).toBeNull()
    expect(moved(LOCAL, at("http://127.0.0.1:8787/sign-in"))).toBeNull()
  })
})
