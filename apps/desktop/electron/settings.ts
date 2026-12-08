// What the user has chosen for the app as a whole, kept in one file in its data folder.
import fs from "node:fs"
import path from "node:path"

import {
  PROVIDERS,
  type EnvVar,
  type ProviderId,
  type ProviderSettings,
  type Settings,
  VERSIONS_KEPT_DAYS,
} from "../shared/api"
import { missing, setAside, writeWhole } from "./atomic"

/** A list of names, from what may be anything: the strings in it, each once. */
const names = (given: unknown): string[] => [
  ...new Set(
    (Array.isArray(given) ? given : [])
      .filter((one): one is string => typeof one === "string")
      .map((one) => one.trim())
      .filter(Boolean)
  ),
]

/** What is set in an agent's environment, from what may be anything. */
const variables = (given: unknown): EnvVar[] =>
  (Array.isArray(given) ? given : []).flatMap(
    (one: Partial<EnvVar> | null): EnvVar[] =>
      typeof one?.name === "string" && typeof one.value === "string"
        ? [{ name: one.name.trim(), value: one.value }]
        : []
  )

/**
 * What is chosen about an agent, from what was kept or what the window gave, either of
 * which may be anything: each thing as it should be, or as `otherwise` has it.
 */
export function providerSettings(
  given: unknown,
  otherwise: ProviderSettings
): ProviderSettings {
  const read = (given ?? {}) as Partial<Record<keyof ProviderSettings, unknown>>
  const text = (key: "binary" | "home" | "args") =>
    typeof read[key] === "string" ? read[key].trim() : otherwise[key]
  return {
    enabled:
      typeof read.enabled === "boolean" ? read.enabled : otherwise.enabled,
    binary: text("binary"),
    home: text("home"),
    args: text("args"),
    env: read.env === undefined ? otherwise.env : variables(read.env),
    hidden: read.hidden === undefined ? otherwise.hidden : names(read.hidden),
    favorites:
      read.favorites === undefined
        ? otherwise.favorites
        : names(read.favorites),
    custom: read.custom === undefined ? otherwise.custom : names(read.custom),
  }
}

/**
 * An agent as it is until something is chosen about it. Claude Code is what the app was
 * made around, and is on; the others, opencode among them, are for whoever switches
 * them on.
 */
export const providerDefaults = (id: ProviderId): ProviderSettings => ({
  enabled: id === "claude",
  binary: "",
  home: "",
  args: "",
  env: [],
  hidden: [],
  favorites: [],
  custom: [],
})

/**
 * Keeps a secret so that the file it is written in does not give it away: the system's
 * own keeping, where there is one. What is set in an agent's environment is often a key.
 */
export type Vault = {
  seal(text: string): string
  unseal(sealed: string): string
}

/**
 * What setting a value in an agent's environment comes to on a machine that has nowhere
 * to keep it safely: it is not kept, rather than kept in the open in the settings file.
 */
export class Unsealed extends Error {
  constructor() {
    super(
      "This machine has nowhere to keep keys safely, so the variables were not saved. Set them where the agent is started instead (its own config, or the terminal it runs from)."
    )
  }
}

type Saved = Partial<Settings> & {
  providers?: Partial<Record<ProviderId, unknown>>
  /** a GitHub account, as versions before 0.0.23 backed projects up to: forgotten */
  github?: unknown
  /**
   * The Enclose account signed in to, for each server it is kept on (Enclose's own, and
   * any a run from a checkout signs in on), with what signs in to it sealed.
   */
  accounts?: Record<string, { email: string; name: string; sealed: string }>
  /** for each server, the projects taken off Enclose Cloud there: not backed up again */
  notBackedUp?: Record<string, string[]>
  /** this computer has been signed in to an Enclose account on, once at least */
  signedIn?: true
}

/** An Enclose account, as the app keeps it: who, and the token of its session. */
export type KeptAccount = { email: string; name: string; token: string }

export class SettingsStore {
  private readonly file: string
  private readonly defaults: Settings
  private readonly vault: Vault | null
  private saved: Saved = {}
  /**
   * Where a settings file that could not be read was moved to, as the app was opened:
   * null where there was none such. The defaults stand in its place.
   */
  readonly aside: string | null = null

  constructor(file: string, defaults: Settings, vault: Vault | null = null) {
    this.file = file
    this.defaults = defaults
    this.vault = vault
    let text: string
    try {
      text = fs.readFileSync(file, "utf8")
    } catch (error) {
      if (missing(error)) return
      text = ""
    }
    let read: unknown = null
    try {
      read = JSON.parse(text)
    } catch {
      // cut short, or something else: read as nothing
    }
    if (typeof read === "object" && read !== null && !Array.isArray(read)) {
      this.saved = read
      // for the user alone to read, however it was written before
      try {
        fs.chmodSync(file, 0o600)
      } catch {
        // (it is written so the next time anything is set)
      }
      // the GitHub sign-in of a version that backed projects up there: no longer used
      if ("github" in this.saved) {
        delete this.saved.github
        this.write()
      }
      return
    }
    // What cannot be read is kept, out of the way, rather than written over the first
    // time anything is set: the keys and the account's sign-in in it with the rest.
    this.aside = setAside(file)
  }

  get(): Settings {
    const folder = this.saved.projectsFolder
    const { lookOver, analytics, versions, versionsKeptDays } = this.saved
    return {
      projectsFolder:
        typeof folder === "string" && folder
          ? folder
          : this.defaults.projectsFolder,
      lookOver:
        typeof lookOver === "boolean" ? lookOver : this.defaults.lookOver,
      analytics:
        typeof analytics === "boolean" ? analytics : this.defaults.analytics,
      versions:
        typeof versions === "boolean" ? versions : this.defaults.versions,
      versionsKeptDays:
        typeof versionsKeptDays === "number" &&
        Number.isInteger(versionsKeptDays) &&
        versionsKeptDays >= VERSIONS_KEPT_DAYS.min &&
        versionsKeptDays <= VERSIONS_KEPT_DAYS.max
          ? versionsKeptDays
          : this.defaults.versionsKeptDays,
    }
  }

  set(patch: Partial<Settings>): Settings {
    this.saved = { ...this.saved, ...patch }
    this.write()
    return this.get()
  }

  /** What is kept about the agents, as it is kept: one that is none of them left out. */
  private kept(): Partial<Record<ProviderId, unknown>> {
    const { providers } = this.saved
    if (typeof providers !== "object" || providers === null) return {}
    return Object.fromEntries(
      PROVIDERS.flatMap((id) =>
        providers[id] === undefined ? [] : [[id, providers[id]]]
      )
    )
  }

  /** What is chosen about one of the agents. */
  provider(id: ProviderId): ProviderSettings {
    const kept = this.kept()[id] as { env?: unknown } | undefined
    const env = (Array.isArray(kept?.env) ? kept.env : []).map(
      (one: { name?: unknown; value?: unknown; sealed?: unknown } | null) => {
        if (typeof one?.sealed !== "string") return one
        try {
          return { name: one.name, value: this.vault?.unseal(one.sealed) ?? "" }
        } catch {
          return { name: one.name, value: "" }
        }
      }
    )
    return providerSettings({ ...kept, env }, providerDefaults(id))
  }

  /**
   * Change what is chosen about one, in as much as `patch` says anything of it. Throws
   * Unsealed, and keeps nothing of it, where a value in its environment would have to be
   * kept in the open: one kept so before, as it was, stays.
   */
  setProvider(id: ProviderId, patch: unknown): ProviderSettings {
    const next = providerSettings(patch, this.provider(id))
    const { vault } = this
    if (!vault) {
      const kept = (this.kept()[id] as { env?: unknown } | undefined)?.env
      const open = variables(kept)
      if (
        next.env.some(
          ({ name, value }) =>
            value &&
            !open.some((one) => one.name === name && one.value === value)
        )
      )
        throw new Unsealed()
    }
    this.saved = {
      ...this.saved,
      providers: {
        ...this.kept(),
        [id]: {
          ...next,
          env: next.env.map(({ name, value }) =>
            vault && value
              ? { name, sealed: vault.seal(value) }
              : { name, value }
          ),
        },
      },
    }
    this.write()
    return next
  }

  /**
   * The Enclose account signed in to on this server: null where there is none, or where
   * what was kept cannot be had back.
   */
  account(server: string): KeptAccount | null {
    const kept = this.saved.accounts?.[server]
    if (!kept || !this.vault) return null
    try {
      return {
        email: kept.email,
        name: kept.name,
        token: this.vault.unseal(kept.sealed),
      }
    } catch {
      return null
    }
  }

  /** Keep the account signed in to on this server, sealed, or forget it. Not kept where nothing can seal it. */
  setAccount(server: string, account: KeptAccount | null): boolean {
    if (account && !this.vault) return false
    const accounts = { ...this.saved.accounts }
    delete accounts[server]
    if (account)
      accounts[server] = {
        email: account.email,
        name: account.name,
        sealed: this.vault!.seal(account.token),
      }
    const rest = { ...this.saved }
    delete rest.accounts
    this.saved = Object.keys(accounts).length > 0 ? { ...rest, accounts } : rest
    this.write()
    return true
  }

  /**
   * What is kept for one server (its account, and the projects taken off it), kept for
   * another instead: the same server, at a new address. Nothing kept for the new one
   * already is replaced.
   */
  moveServer(from: string, to: string) {
    const { accounts, notBackedUp } = this.saved
    const account = accounts?.[from]
    const off = notBackedUp?.[from]
    if (!account && !off) return
    const next = { ...this.saved }
    if (accounts) {
      const moved = { ...accounts }
      delete moved[from]
      if (account && !moved[to]) moved[to] = account
      next.accounts = moved
    }
    if (notBackedUp) {
      const moved = { ...notBackedUp }
      delete moved[from]
      if (off && !moved[to]) moved[to] = off
      next.notBackedUp = moved
    }
    this.saved = next
    this.write()
  }

  /** Whether this computer has been signed in to an Enclose account on, ever. */
  signedInBefore(): boolean {
    return this.saved.signedIn === true
  }

  /** It has been, now: kept for good. */
  setSignedIn() {
    if (this.saved.signedIn) return
    this.saved = { ...this.saved, signedIn: true }
    this.write()
  }

  /** The projects taken off Enclose Cloud on this server: not backed up again. */
  notBackedUp(server: string): string[] {
    return this.saved.notBackedUp?.[server] ?? []
  }

  setNotBackedUp(server: string, ids: string[]) {
    const kept = { ...this.saved.notBackedUp }
    if (ids.length) kept[server] = [...new Set(ids)]
    else delete kept[server]
    const rest = { ...this.saved }
    delete rest.notBackedUp
    this.saved = Object.keys(kept).length
      ? { ...rest, notBackedUp: kept }
      : rest
    this.write()
  }

  private write() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    // (sealed or not, what is in it is the user's alone to read; and it is written whole,
    // or the keys and the sign-in in it could be lost with the rest)
    writeWhole(this.file, JSON.stringify(this.saved, null, 2), 0o600)
  }
}
