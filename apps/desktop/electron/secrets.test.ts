import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { secretAnswerOf, type SecretAnswer } from "../shared/secrets-format"
import {
  NO_KEEPING,
  ownSerial,
  Secrets,
  sendSecrets,
  type SecretLink,
} from "./secrets"

let dir: string
let file: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "secrets-"))
  file = path.join(dir, "secrets.json")
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

/** A vault that only looks sealed: enough to see that nothing is kept as it was given. */
const vault = {
  seal: (text: string) => Buffer.from(`sealed:${text}`).toString("base64"),
  unseal: (sealed: string) =>
    Buffer.from(sealed, "base64")
      .toString()
      .replace(/^sealed:/, ""),
}

describe("the secrets kept", () => {
  it("keeps one for every board, and a board's own in its place", () => {
    const secrets = new Secrets(file, vault)
    secrets.keep("p1", "main", "WIFI_SSID", "home", null, 1)
    secrets.keep("p1", "main", "WIFI_PASSWORD", "hunter2", null, 2)
    secrets.keep("p1", "main", "WIFI_PASSWORD", "lab-pass", "SN42", 3)
    secrets.keep("p1", "other", "TOKEN", "t", null, 4)
    expect(secrets.values("p1", "main", null)).toEqual({
      WIFI_SSID: "home",
      WIFI_PASSWORD: "hunter2",
    })
    expect(secrets.values("p1", "main", "SN42")).toEqual({
      WIFI_SSID: "home",
      WIFI_PASSWORD: "lab-pass",
    })
    expect(secrets.values("p1", "main", "SN7")).toEqual({
      WIFI_SSID: "home",
      WIFI_PASSWORD: "hunter2",
    })
    expect(secrets.list("p1", "main")).toEqual([
      { firmware: "main", name: "WIFI_PASSWORD", board: null, at: 2 },
      { firmware: "main", name: "WIFI_PASSWORD", board: "SN42", at: 3 },
      { firmware: "main", name: "WIFI_SSID", board: null, at: 1 },
    ])
    // never in the file as it was given, and the file is only its user's
    const text = fs.readFileSync(file, "utf8")
    expect(text).not.toContain("hunter2")
    expect(text).not.toContain("lab-pass")
    if (process.platform !== "win32")
      expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    // read again, as at the next start
    expect(new Secrets(file, vault).values("p1", "main", "SN42")).toEqual({
      WIFI_SSID: "home",
      WIFI_PASSWORD: "lab-pass",
    })
  })

  it("keeps one in place of the same, and takes one away", () => {
    const secrets = new Secrets(file, vault)
    secrets.keep("p1", "main", "KEY", "one", null)
    secrets.keep("p1", "main", "KEY", "two", null)
    expect(secrets.values("p1", "main", null)).toEqual({ KEY: "two" })
    expect(secrets.remove("p1", "main", "KEY", "SN1")).toBe(false)
    expect(secrets.remove("p1", "main", "KEY", null)).toBe(true)
    expect(secrets.list("p1")).toEqual([])
    // (taken off its boards as they are next sent theirs, until it is kept again)
    expect(new Secrets(file, vault).removedFor("p1", "main", "SN1")).toEqual([
      "KEY",
    ])
    secrets.keep("p1", "main", "KEY", "one", null)
    expect(secrets.removedFor("p1", "main", null)).toEqual([])
    secrets.keep("p2", "main", "KEY", "one", null)
    secrets.remove("p1", "main", "KEY", null)
    secrets.forget("p1")
    expect(secrets.list("p1")).toEqual([])
    expect(secrets.removedFor("p1", "main", null)).toEqual([])
    expect(secrets.list("p2")).toHaveLength(1)
  })

  it("takes a board's own USB serial number, never one its chip gives every board", () => {
    expect(ownSerial("5C3A9F21B044")).toBe("5C3A9F21B044")
    expect(ownSerial("DC:DA:0C:21:4B:E8")).toBe("DC:DA:0C:21:4B:E8")
    for (const generic of [
      "0001",
      "",
      "000000000000",
      "1234567890",
      "0123456789ABCDEF",
      null,
      42,
    ])
      expect(ownSerial(generic)).toBeNull()
  })

  it("refuses what a board could not keep", () => {
    const secrets = new Secrets(file, vault)
    expect(() => secrets.keep("p1", "main", "wifi", "x", null)).toThrow(
      /capital/
    )
    expect(() => secrets.keep("p1", "main", "KEY", "", null)).toThrow(/nothing/)
    expect(() => secrets.keep("p1", "../x", "KEY", "v", null)).toThrow(
      /no firmware/
    )
    for (let i = 0; i < 8; i++) secrets.keep("p1", "main", `K${i}`, "v", null)
    expect(() => secrets.keep("p1", "main", "K8", "v", null)).toThrow(
      /8 secrets at most/
    )
    // (one there already may still change)
    secrets.keep("p1", "main", "K0", "w", "SN1")
  })

  it("keeps none where there is nowhere safe to", () => {
    const secrets = new Secrets(file, null)
    expect(secrets.unavailable()).toBe(NO_KEEPING)
    expect(() => secrets.keep("p1", "main", "KEY", "v", null)).toThrow(
      NO_KEEPING
    )
    expect(secrets.list("p1")).toEqual([])
  })

  it("sets a file it cannot read aside, and begins again", () => {
    fs.writeFileSync(file, "{ not json")
    const secrets = new Secrets(file, vault)
    expect(secrets.list("p1")).toEqual([])
    secrets.keep("p1", "main", "KEY", "v", null)
    expect(fs.readdirSync(dir).some((one) => one.includes("corrupt"))).toBe(
      true
    )
  })
})

/** A board, as the library has it (secret.cpp): what it keeps, and what it answers. */
function board(
  kept: Record<string, string> = {},
  answering = true,
  runs: string | null = "main"
) {
  const said: string[] = []
  const heard: SecretAnswer[] = []
  let pending: { name: string; value: string } | null = null
  let changed = false
  let restarted = false
  const answer = (line: string) => heard.push(secretAnswerOf(line)!)
  const link: SecretLink = {
    serial: null,
    send: (line) => {
      said.push(line)
      if (!answering) return
      const [, verb, arg] = /^enclose-secret (\S+) ?(.*)$/.exec(line)!
      if (verb === "list") {
        for (const name of Object.keys(kept))
          answer(`enclose-secret has ${name}`)
        answer(
          `enclose-secret listed ${Object.keys(kept).length}${runs ? ` ${runs}` : ""}`
        )
      } else if (verb === "set") {
        pending = { name: arg, value: "" }
        answer("enclose-secret ok")
      } else if (verb === "add") {
        pending!.value += Buffer.from(arg, "hex").toString("utf8")
        answer("enclose-secret ok")
      } else if (verb === "keep") {
        // (written only where it differs, as the library does)
        if (kept[pending!.name] !== pending!.value) changed = true
        kept[pending!.name] = pending!.value
        answer("enclose-secret ok")
      } else if (verb === "erase") {
        delete kept[arg]
        changed = true
        answer("enclose-secret ok")
      } else if (verb === "done") {
        restarted = changed
        answer(`enclose-secret ${changed ? "restarting" : "unchanged"}`)
      }
    },
    next: async () => heard.shift() ?? null,
    close: () => {},
  }
  return { link, kept, said, restarted: () => restarted }
}

describe("sending a board its secrets", () => {
  it("sends what is kept, and takes off what the user took away", async () => {
    const one = board({ WIFI_SSID: "home", OLD: "x", THEIRS: "y" })
    const long = "k".repeat(100)
    const sent = await sendSecrets(
      one.link,
      "main",
      { WIFI_SSID: "home", WIFI_PASSWORD: "hunter2", API_KEY: long },
      ["OLD"]
    )
    expect(sent).toEqual({
      set: ["API_KEY", "WIFI_PASSWORD", "WIFI_SSID"],
      erased: ["OLD"],
      restarted: true,
    })
    // (one the app merely does not have is left on it)
    expect(one.kept).toEqual({
      WIFI_SSID: "home",
      THEIRS: "y",
      WIFI_PASSWORD: "hunter2",
      API_KEY: long,
    })
    // (never a value in a line as it is: in hex, a piece at a time)
    expect(one.said.join("\n")).not.toContain("hunter2")
    expect(one.said.filter((line) => line.includes(" add "))).toHaveLength(6)
  })

  it("restarts nothing where nothing changed", async () => {
    const one = board({ KEY: "v" })
    const sent = await sendSecrets(one.link, "main", { KEY: "v" })
    expect(sent.restarted).toBe(false)
    expect(one.said).toEqual([
      "enclose-secret list",
      "enclose-secret set KEY",
      "enclose-secret add 76",
      "enclose-secret keep",
      "enclose-secret done",
    ])
  })

  it("says so where the board refuses one", async () => {
    const one = board()
    // (a board that answers keep with no)
    const queue: SecretAnswer[] = []
    const refusing: SecretLink = {
      ...one.link,
      send: (line) =>
        line === "enclose-secret keep"
          ? void queue.push({
              kind: "no",
              why: "a board keeps 8 secrets at most",
            })
          : one.link.send(line),
      next: async (ms) => queue.shift() ?? (await one.link.next(ms)),
    }
    await expect(sendSecrets(refusing, "main", { KEY: "v" })).rejects.toThrow(
      "The board would not take it: a board keeps 8 secrets at most."
    )
  })

  it("says what to do where the board never answers", async () => {
    const one = board({}, false)
    const realNow = Date.now
    let now = 0
    Date.now = () => (now += 2000)
    try {
      await expect(sendSecrets(one.link, "main", { KEY: "v" })).rejects.toThrow(
        /library before 1\.3\.0.*question of its own/
      )
    } finally {
      Date.now = realNow
    }
  })

  it("sends nothing to a board that runs another firmware, or does not say", async () => {
    for (const runs of ["other", null]) {
      const one = board({ KEY: "old" }, true, runs)
      await expect(
        sendSecrets(one.link, "main", { KEY: "v" }, ["KEY"])
      ).rejects.toThrow(/nothing was sent/i)
      expect(one.said).toEqual(["enclose-secret list"])
      expect(one.kept).toEqual({ KEY: "old" })
    }
  })
})
