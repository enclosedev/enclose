// Antigravity CLI (`agy`), Google's command-line agent, as one of the agents the app
// runs. It is started as `agy acp`, which speaks the Agent Client Protocol (JSON-RPC)
// on its standard input and output: a session is a conversation, a prompt is one message
// answered, and what it does on the way arrives as updates. The account it works for is
// whichever is signed in to Antigravity on this machine (or a Gemini API key / ADC set
// in its environment).
import { execFile } from "node:child_process"
import os from "node:os"
import { promisify } from "node:util"

import { EFFORTS, type Access, type ModelChoice } from "../shared/api"
import {
  KINDS,
  field,
  lookAt,
  runTurn,
  type AcpAgent,
  type AcpPromptBlock,
  type AcpStepContext,
  type AcpToolCall,
} from "./acp"
import type { Launch, Looked } from "./providers"
import { RpcError, type Peer } from "./rpc"
import { changesOnlyInside, guideAgain, type Turn } from "./turn"

const run = promisify(execFile)

/** A config option as `agy acp` returns it from `session/new`. */
export type AntigravityConfigOption = {
  id?: string
  currentValue?: string | null
  options?: { value?: string; name?: string }[] | null
}

/** The flat model-and-effort entries `agy acp` also includes in `session/new`. */
export type AntigravityModelState = {
  currentModelId?: string | null
  availableModels?: { modelId: string; name?: string | null }[]
}

type Hello = {
  agentInfo?: { name?: string; version?: string } | null
}

/**
 * What Antigravity says of its models, as the app offers them. Base models come from the
 * `model` config option; which thinking levels each supports is told by the per-effort
 * entries in `models.availableModels` (`<modelId>-<effort>`), falling back to the
 * `thought_level` config option when that list is absent.
 */
export function antigravityModels(
  configOptions: AntigravityConfigOption[] | null | undefined,
  modelState?: AntigravityModelState | null
): ModelChoice[] {
  const modelOpt = (configOptions ?? []).find((option) => option.id === "model")
  const thoughtOpt = (configOptions ?? []).find(
    (option) => option.id === "thought_level"
  )
  const rows = (modelOpt?.options ?? []).flatMap((option) =>
    option.value
      ? [{ value: option.value, name: option.name ?? option.value }]
      : []
  )
  const variants = new Set(
    (modelState?.availableModels ?? []).map((one) => one.modelId)
  )
  const fallbackEfforts = EFFORTS.filter((effort) =>
    (thoughtOpt?.options ?? []).some((option) => option.value === effort)
  )
  const effortsOf = (id: string) => {
    if (variants.size === 0) return fallbackEfforts
    const matched = EFFORTS.filter((effort) => variants.has(`${id}-${effort}`))
    if (matched.length > 0) return matched
    return variants.has(id) ? [] : fallbackEfforts
  }
  const standing = rows.find((row) => row.value === modelOpt?.currentValue)
  return [
    {
      id: null,
      name: "Default",
      short: standing?.name ?? "Default",
      detail: "The model Antigravity is set to run",
      efforts: standing ? effortsOf(standing.value) : [],
    },
    ...rows.map((row): ModelChoice => ({
      id: row.value,
      name: row.name,
      short: row.name,
      detail: "",
      efforts: effortsOf(row.value),
    })),
  ]
}

/**
 * Which non-interactive auth method the environment calls for, if any. Cached Google
 * OAuth credentials are reused automatically by `agy acp` on `session/new` without
 * calling `authenticate` (calling `authenticate` with `oauth-personal` opens a browser).
 */
const authMethod = (
  launch: Launch
): "gemini-api-key" | "agent-platform" | null => {
  if (launch.env.GEMINI_API_KEY?.trim()) return "gemini-api-key"
  const adc = launch.env.AGY_ADC_AUTH?.trim().toLowerCase()
  if (adc === "true" || adc === "1") return "agent-platform"
  return null
}

/** Whether a JSON-RPC error from `agy acp` means nobody is signed in. */
const isAuthError = (error: unknown) =>
  error instanceof RpcError &&
  (error.code === -32000 || /auth|sign.?in|log.?in/i.test(error.message))

/** How much Antigravity may do without asking, in its own session mode names. */
const MODES: Record<Access, string> = {
  supervised: "default",
  edits: "accept-edits",
  auto: "auto",
  full: "auto",
}

/**
 * Antigravity's command line: `acp`, with `--dangerously-skip-permissions` when full
 * access is chosen, followed by any extra arguments the user added.
 */
const command = (launch: Launch, access?: Access) => [
  "acp",
  ...(access === "full" ? ["--dangerously-skip-permissions"] : []),
  ...launch.args,
]

/**
 * Whether a tool call is to one of the app's own tools, and if so which. Antigravity
 * invokes lazy HTTP MCP tools via `call_mcp_tool` with `ServerName` and `ToolName` in
 * `rawInput`, and may also call eager ones directly by name.
 */
const ours = (call: AcpToolCall, turn: Turn) => {
  if (call.name === "call_mcp_tool") {
    const server = field(call.rawInput, "ServerName", "serverName")
    const named = field(call.rawInput, "ToolName", "toolName")
    const tools = turn.tools[server]
    if (tools?.some((tool) => tool.name === named))
      return `mcp__${server}__${named}`
    return null
  }
  if (call.kind && call.kind !== "other") return null
  for (const [set, tools] of Object.entries(turn.tools))
    for (const tool of tools)
      if (
        call.name === `mcp__${set}__${tool.name}` ||
        call.name === `${set}__${tool.name}`
      )
        return `mcp__${set}__${tool.name}`
  return null
}

/** A tool call in a few words: what kind of thing, and on what. */
const step = (
  call: AcpToolCall,
  ctx: AcpStepContext
): { name: string; detail: string } => {
  if (ctx.own) {
    const input =
      call.name === "call_mcp_tool"
        ? ((call.rawInput as { Arguments?: unknown; arguments?: unknown } | null)
            ?.Arguments ??
          (call.rawInput as { arguments?: unknown } | null)?.arguments)
        : call.rawInput
    return ctx.turn.describe(ctx.own, input)
  }
  const kind = call.kind && call.kind !== "other" ? call.kind : ""
  const file = field(
    call.rawInput,
    "Path",
    "path",
    "file_path",
    "filePath",
    "target_file",
    "TargetFile"
  )
  const detail =
    kind === "execute"
      ? field(call.rawInput, "CommandLine", "command", "cmd")
      : kind === "search"
        ? field(call.rawInput, "Query", "query", "pattern", "regex")
        : kind === "fetch"
          ? field(call.rawInput, "Url", "url", "query")
          : ctx.relative(file || (call.locations?.[0]?.path ?? ""))
  if (KINDS[kind])
    return { name: KINDS[kind], detail: detail || (call.title ?? "") }
  const called =
    field(call.rawInput, "ToolName", "tool_name") ||
    call.title ||
    call.name ||
    "Tool"
  return { name: called.replaceAll("__", " "), detail }
}

/** Email printed by `agy login --status`, if any: e.g. "Signed in as someone@example.com (Google OAuth)." */
async function statusEmail(launch: Launch): Promise<string | null> {
  try {
    const { stdout } = await run(launch.path, ["login", "--status"], {
      env: launch.env,
      timeout: 5000,
      cwd: os.tmpdir(),
    })
    return /Signed in as ([^\s(]+)/i.exec(stdout)?.[1] ?? null
  } catch {
    return null
  }
}

/**
 * What the installed Antigravity CLI says of itself: its version, the account it is
 * signed in to, and the models it offers. The temporary session used to read its model
 * list is closed right after so none are left behind.
 */
const look = async (
  peer: Peer,
  launch: Launch,
  hello: Hello
): Promise<Looked> => {
  const version = hello.agentInfo?.version ?? null
  const method = authMethod(launch)
  if (method) {
    const ok = await peer
      .request("authenticate", { methodId: method })
      .then(() => true)
      .catch(() => false)
    if (!ok)
      return { version, signedIn: false, account: null, trouble: null, models: [] }
  }
  let made: {
    sessionId: string
    configOptions?: AntigravityConfigOption[] | null
    models?: AntigravityModelState | null
    _meta?: {
      antigravity?: { tier?: { name?: string | null } | null } | null
    } | null
  }
  try {
    made = await peer.request("session/new", {
      cwd: os.tmpdir(),
      mcpServers: [],
    })
  } catch (error) {
    if (isAuthError(error))
      return { version, signedIn: false, account: null, trouble: null, models: [] }
    throw error
  }
  await peer
    .request("session/close", { sessionId: made.sessionId })
    .catch(() => {})
  const tier = made._meta?.antigravity?.tier?.name?.trim() || null
  const account =
    method === "gemini-api-key"
      ? "API key"
      : method === "agent-platform"
        ? "Google Cloud"
        : tier ?? (await statusEmail(launch))
  return {
    version,
    signedIn: true,
    account,
    trouble: null,
    models: antigravityModels(made.configOptions, made.models),
  }
}

// Antigravity takes both words and pictures in a message
const prompt = (
  turn: Turn,
  resumed: boolean,
  pieces: AcpPromptBlock[]
): AcpPromptBlock[] => [
  ...(resumed && turn.guideChanged
    ? [{ type: "text" as const, text: guideAgain(turn.guide) }]
    : []),
  ...pieces,
]

/** Antigravity CLI, as the shared ACP driver is handed it. */
const antigravity: AcpAgent<Hello> = {
  id: "antigravity",
  name: "Antigravity CLI",
  command,
  auth: (launch) => {
    const methodId = authMethod(launch)
    if (!methodId) return null
    return {
      methodId,
      signedOut:
        methodId === "gemini-api-key"
          ? "Antigravity CLI could not sign in with GEMINI_API_KEY. Check the key in Settings, then try again."
          : "Antigravity CLI could not sign in with Google Cloud ADC. Run `gcloud auth application-default login`, then try again.",
    }
  },
  look,
  session: {
    meta: (turn) => ({
      antigravity: { systemPrompt: { append: turn.guide } },
    }),
    settings: (turn, access) => [
      { configId: "mode", value: MODES[access] },
      ...(turn.manner.model
        ? [{ configId: "model", value: turn.manner.model }]
        : []),
      ...(turn.manner.effort
        ? [{ configId: "thought_level", value: turn.manner.effort }]
        : []),
    ],
    signedOut:
      "Nobody is signed in to Antigravity CLI. Sign in from Settings or run `agy login` in a terminal, then try again.",
  },
  prompt,
  tool: {
    ours,
    step,
    // The app's own tools are the point of it: they are never asked about. Full access
    // is auto-approved, and edits inside the project folder are allowed in `edits` mode.
    allow: (call, access, { own, turn }) => {
      if (own) return ["allow_once", "allow_always"]
      if (access === "full") return ["allow_always", "allow_once"]
      if (
        access === "edits" &&
        call.kind === "edit" &&
        changesOnlyInside(turn.cwd, call)
      )
        return ["allow_once", "allow_always"]
      return null
    },
  },
}

/**
 * What the installed Antigravity CLI says of itself: its version, the account it is
 * signed in to, and the models it offers.
 */
export async function lookAtAntigravity(launch: Launch): Promise<Looked> {
  return lookAt(launch, antigravity)
}

/** One turn of a conversation, run by Antigravity CLI. Resolves once it is over. */
export async function runAntigravity(turn: Turn): Promise<void> {
  return runTurn(turn, antigravity)
}
