import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  providerDefaults,
  providerSettings,
  SettingsStore,
  Unsealed,
} from "./settings"

let dir: string
let file: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "enclose-settings-"))
  file = path.join(dir, "settings.json")
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})
const DEFAULTS = {
  projectsFolder: "/projects",
  lookOver: true,
  analytics: true,
  versions: true,
  versionsKeptDays: 3,
}

describe("providerSettings", () => {
  it("starts with Claude Code on and the others off", () => {
    expect(providerDefaults("claude").enabled).toBe(true)
    expect(providerDefaults("opencode").enabled).toBe(false)
    expect(providerDefaults("codex").enabled).toBe(false)
    expect(providerDefaults("grok").enabled).toBe(false)
  })

  it("takes what is as it should be, and leaves the rest as it was", () => {
    const was = { ...providerDefaults("codex"), binary: "codex-beta" }
    expect(
      providerSettings(
        {
          enabled: "yes",
          binary: 7,
          home: "  ~/.codex-work ",
          env: [
            { name: " OPENAI_API_KEY ", value: " sk " },
            { name: "X" },
            null,
          ],
          hidden: ["a", "a", " ", 3, "b"],
        },
        was
      )
    ).toEqual({
      ...was,
      home: "~/.codex-work",
      env: [{ name: "OPENAI_API_KEY", value: " sk " }],
      hidden: ["a", "b"],
    })
    expect(providerSettings(null, was)).toEqual(was)
  })
})

describe("SettingsStore", () => {
  it("keeps what is chosen about each agent, apart from the rest", () => {
    const store = new SettingsStore(file, DEFAULTS)
    store.set({ lookOver: false })
    store.setProvider("grok", { enabled: true, custom: ["grok-build"] })
    store.setProvider("grok", { hidden: ["grok-4.5"] })

    const again = new SettingsStore(file, DEFAULTS)
    expect(again.get()).toEqual({
      projectsFolder: "/projects",
      lookOver: false,
      analytics: true,
      versions: true,
      versionsKeptDays: 3,
    })
    expect(again.provider("grok")).toEqual({
      ...providerDefaults("grok"),
      enabled: true,
      custom: ["grok-build"],
      hidden: ["grok-4.5"],
    })
    expect(again.provider("claude")).toEqual(providerDefaults("claude"))
  })

  it("keeps the count of how the app is used switched off", () => {
    new SettingsStore(file, DEFAULTS).set({ analytics: false })
    expect(new SettingsStore(file, DEFAULTS).get().analytics).toBe(false)
  })

  it("has each conversation have a project its own way until that is switched off", () => {
    expect(new SettingsStore(file, DEFAULTS).get().versions).toBe(true)
    new SettingsStore(file, DEFAULTS).set({ versions: false })
    expect(new SettingsStore(file, DEFAULTS).get().versions).toBe(false)
  })

  it("reads a file from before there were agents to choose about", () => {
    fs.writeFileSync(file, JSON.stringify({ projectsFolder: "/mine" }))
    const store = new SettingsStore(file, DEFAULTS)
    expect(store.provider("claude")).toEqual(providerDefaults("claude"))
    store.setProvider("codex", { enabled: true })
    expect(new SettingsStore(file, DEFAULTS).get().projectsFolder).toBe("/mine")
  })

  it("has the system keep what is set in an environment, where it can", () => {
    const vault = {
      seal: (text: string) => Buffer.from(text).toString("hex"),
      unseal: (sealed: string) => Buffer.from(sealed, "hex").toString(),
    }
    const store = new SettingsStore(file, DEFAULTS, vault)
    store.setProvider("codex", {
      env: [
        { name: "OPENAI_API_KEY", value: "sk-secret" },
        { name: "EMPTY", value: "" },
      ],
    })
    // changing another agent leaves it kept as it was
    store.setProvider("claude", { args: "--chrome" })
    const written = fs.readFileSync(file, "utf8")
    expect(written).not.toContain("sk-secret")
    expect(written).toContain("OPENAI_API_KEY")

    expect(
      new SettingsStore(file, DEFAULTS, vault).provider("codex").env
    ).toEqual([
      { name: "OPENAI_API_KEY", value: "sk-secret" },
      { name: "EMPTY", value: "" },
    ])
    // a system that will not give it back: the name stands, the value is to be given again
    const broken = {
      ...vault,
      unseal: () => {
        throw new Error("no keychain")
      },
    }
    expect(
      new SettingsStore(file, DEFAULTS, broken).provider("codex").env
    ).toEqual([
      { name: "OPENAI_API_KEY", value: "" },
      { name: "EMPTY", value: "" },
    ])
  })

  it("keeps the Enclose account signed in to on each server, its token sealed", () => {
    const vault = {
      seal: (text: string) => Buffer.from(text).toString("hex"),
      unseal: (sealed: string) => Buffer.from(sealed, "hex").toString(),
    }
    const store = new SettingsStore(file, DEFAULTS, vault)
    const ada = { email: "ada@example.com", name: "Ada", token: "session-1" }
    expect(store.setAccount("https://enclose.cloud", ada)).toBe(true)
    store.setAccount("http://localhost:8787", { ...ada, token: "session-2" })
    expect(fs.readFileSync(file, "utf8")).not.toContain("session-1")

    const again = new SettingsStore(file, DEFAULTS, vault)
    expect(again.account("https://enclose.cloud")).toEqual(ada)
    expect(again.account("http://localhost:8787")?.token).toBe("session-2")
    expect(again.account("https://elsewhere.example")).toBeNull()

    // signed out on one server, still in on the other
    again.setAccount("http://localhost:8787", null)
    expect(again.account("http://localhost:8787")).toBeNull()
    expect(again.account("https://enclose.cloud")).toEqual(ada)
    // and none kept where nothing can seal it
    const open = new SettingsStore(
      path.join(path.dirname(file), "o.json"),
      DEFAULTS
    )
    expect(open.setAccount("https://enclose.cloud", ada)).toBe(false)
    expect(open.account("https://enclose.cloud")).toBeNull()
  })

  it("moves what is kept for a server to its new address", () => {
    const vault = {
      seal: (text: string) => Buffer.from(text).toString("hex"),
      unseal: (sealed: string) => Buffer.from(sealed, "hex").toString(),
    }
    const before = "https://cloud.enclose.dev"
    const now = "https://enclose.cloud"
    const store = new SettingsStore(file, DEFAULTS, vault)
    const ada = { email: "ada@example.com", name: "Ada", token: "session-1" }
    store.setAccount(before, ada)
    store.setAccount("http://localhost:8787", { ...ada, token: "session-2" })
    store.setNotBackedUp(before, ["a"])
    store.moveServer(before, now)

    const again = new SettingsStore(file, DEFAULTS, vault)
    expect(again.account(now)).toEqual(ada)
    expect(again.account(before)).toBeNull()
    expect(again.account("http://localhost:8787")?.token).toBe("session-2")
    expect(again.notBackedUp(now)).toEqual(["a"])
    expect(fs.readFileSync(file, "utf8")).not.toContain(before)

    // a sign-in at the new address already is kept over the old one
    again.setAccount(before, { ...ada, token: "session-old" })
    again.moveServer(before, now)
    expect(again.account(now)?.token).toBe("session-1")
    expect(again.account(before)).toBeNull()
    // and with nothing kept for the old address, nothing is written
    const written = fs.statSync(file).mtimeMs
    again.moveServer(before, now)
    expect(fs.statSync(file).mtimeMs).toBe(written)
  })

  it("keeps that this computer has been signed in on, for good", () => {
    const store = new SettingsStore(file, DEFAULTS)
    expect(store.signedInBefore()).toBe(false)
    store.setSignedIn()
    expect(new SettingsStore(file, DEFAULTS).signedInBefore()).toBe(true)
  })

  it("keeps the projects taken off Enclose Cloud, for each server", () => {
    const store = new SettingsStore(file, DEFAULTS)
    store.setNotBackedUp("https://enclose.cloud", ["a", "b", "a"])
    const again = new SettingsStore(file, DEFAULTS)
    expect(again.notBackedUp("https://enclose.cloud")).toEqual(["a", "b"])
    expect(again.notBackedUp("http://localhost:8787")).toEqual([])
    again.setNotBackedUp("https://enclose.cloud", [])
    expect(fs.readFileSync(file, "utf8")).not.toContain("notBackedUp")
  })

  it("keeps no key in the open where the system has nowhere to keep it", () => {
    const store = new SettingsStore(file, DEFAULTS)
    expect(() =>
      store.setProvider("grok", {
        env: [{ name: "XAI_API_KEY", value: "xai-1" }],
      })
    ).toThrow(Unsealed)
    expect(
      fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""
    ).not.toContain("xai-1")
    expect(store.provider("grok").env).toEqual([])
    // a name with nothing set is no secret
    store.setProvider("grok", { env: [{ name: "XAI_DEBUG", value: "" }] })
    expect(store.provider("grok").env).toEqual([
      { name: "XAI_DEBUG", value: "" },
    ])
  })

  it("leaves what an earlier version kept in the open as it was, and lets it go", () => {
    fs.writeFileSync(
      file,
      JSON.stringify({
        providers: { grok: { env: [{ name: "XAI_API_KEY", value: "xai-1" }] } },
      })
    )
    const store = new SettingsStore(file, DEFAULTS)
    store.setProvider("grok", { args: "--verbose" })
    expect(store.provider("grok").env).toEqual([
      { name: "XAI_API_KEY", value: "xai-1" },
    ])
    store.setProvider("grok", { env: [] })
    expect(fs.readFileSync(file, "utf8")).not.toContain("xai-1")
  })

  it("moves a file it cannot read aside, and writes nothing over it", () => {
    const kept =
      '{ "accounts": { "x": { "sealed": "abc" } }, "projectsFolder": "/mi'
    fs.writeFileSync(file, kept)
    const store = new SettingsStore(file, DEFAULTS)
    expect(store.get().projectsFolder).toBe(DEFAULTS.projectsFolder)
    expect(store.aside).toMatch(/settings\.json\.corrupt-\d+$/)
    store.set({ analytics: false })
    expect(fs.readFileSync(store.aside!, "utf8")).toBe(kept)
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({
      analytics: false,
    })
    fs.rmSync(file)
    expect(new SettingsStore(file, DEFAULTS).aside).toBeNull()
  })

  it("forgets the GitHub sign-in a version that backed projects up there kept", () => {
    fs.writeFileSync(
      file,
      JSON.stringify({
        github: { account: { login: "ada" }, sealed: "abc" },
        analytics: false,
      })
    )
    const store = new SettingsStore(file, DEFAULTS)
    expect(store.get().analytics).toBe(false)
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({
      analytics: false,
    })
  })

  it("is the user's alone to read", () => {
    fs.writeFileSync(file, "{}", { mode: 0o644 })
    const store = new SettingsStore(file, DEFAULTS)
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    fs.rmSync(file)
    store.set({ analytics: false })
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
  })
})
