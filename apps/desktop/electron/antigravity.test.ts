import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  antigravityModels,
  lookAtAntigravity,
  runAntigravity,
} from "./antigravity"
import { fakeAgent, fakeTurn } from "./testing"

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "enclose-antigravity-"))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

const launch = (file: string, env: Record<string, string> = {}) => ({
  path: file,
  args: [],
  env: { ...process.env, ...env },
})
const antigravity = {
  provider: "antigravity" as const,
  model: null,
  effort: null,
}

const CONFIG_OPTIONS = [
  {
    id: "model",
    currentValue: "gemini-4-neon",
    options: [
      { value: "gemini-4-neon", name: "Gemini 4 Neon" },
      { value: "gemini-4-carbon", name: "Gemini 4 Carbon" },
      { value: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
    ],
  },
  {
    id: "thought_level",
    currentValue: "high",
    options: [
      { value: "low", name: "Low" },
      { value: "medium", name: "Medium" },
      { value: "high", name: "High" },
      { value: "xhigh", name: "Extra" },
    ],
  },
]

const MODEL_STATE = {
  currentModelId: "gemini-4-neon-high",
  availableModels: [
    { modelId: "gemini-4-neon-low", name: "Gemini 4 Neon (Low)" },
    { modelId: "gemini-4-neon-medium", name: "Gemini 4 Neon (Medium)" },
    { modelId: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" },
    { modelId: "gemini-4-neon-xhigh", name: "Gemini 4 Neon (XHigh)" },
    { modelId: "gemini-4-carbon-low", name: "Gemini 4 Carbon (Low)" },
    { modelId: "gemini-4-carbon-high", name: "Gemini 4 Carbon (High)" },
    { modelId: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
  ],
}

describe("antigravityModels", () => {
  it("offers models from configOptions with per-model thinking efforts", () => {
    expect(antigravityModels(CONFIG_OPTIONS, MODEL_STATE)).toEqual([
      {
        id: null,
        name: "Default",
        short: "Gemini 4 Neon",
        detail: "The model Antigravity is set to run",
        efforts: ["low", "medium", "high", "xhigh"],
      },
      {
        id: "gemini-4-neon",
        name: "Gemini 4 Neon",
        short: "Gemini 4 Neon",
        detail: "",
        efforts: ["low", "medium", "high", "xhigh"],
      },
      {
        id: "gemini-4-carbon",
        name: "Gemini 4 Carbon",
        short: "Gemini 4 Carbon",
        detail: "",
        efforts: ["low", "high"],
      },
      {
        id: "gemini-pro-orchestrator-neon",
        name: "Orchestrator (Neon)",
        short: "Orchestrator (Neon)",
        detail: "",
        efforts: [],
      },
    ])
  })

  it("falls back to thought_level options when availableModels is absent", () => {
    const models = antigravityModels(CONFIG_OPTIONS)
    expect(models.find((m) => m.id === "gemini-4-carbon")?.efforts).toEqual([
      "low",
      "medium",
      "high",
      "xhigh",
    ])
  })

  it("still offers Default when Antigravity lists nothing", () => {
    expect(antigravityModels(undefined)).toEqual([
      expect.objectContaining({ id: null, short: "Default", efforts: [] }),
    ])
  })
})

describe("lookAtAntigravity", () => {
  const HELLO = `on("initialize", () => ({ agentInfo: { name: "Antigravity ACP Server", version: "1.5.31" } }))`

  it("reads version, plan tier, and models from session/new, and closes the probe session", async () => {
    const log = path.join(dir, "closed.txt")
    const file = fakeAgent(
      dir,
      true,
      `import fs from "node:fs"
${HELLO}
on("session/new", () => ({
  sessionId: "probe-1",
  configOptions: ${JSON.stringify(CONFIG_OPTIONS)},
  models: ${JSON.stringify(MODEL_STATE)},
  _meta: { antigravity: { tier: { name: "Google AI Pro" } } },
}))
on("session/close", (params) => {
  fs.writeFileSync(${JSON.stringify(log)}, params.sessionId)
  return {}
})`
    )
    expect(await lookAtAntigravity(launch(file))).toMatchObject({
      version: "1.5.31",
      signedIn: true,
      account: "Google AI Pro",
      trouble: null,
      models: [
        { id: null, short: "Gemini 4 Neon" },
        { id: "gemini-4-neon" },
        { id: "gemini-4-carbon" },
        { id: "gemini-pro-orchestrator-neon" },
      ],
    })
    expect(fs.readFileSync(log, "utf8")).toBe("probe-1")
  })

  it("reports signed out without calling authenticate when session/new requires auth", async () => {
    const file = fakeAgent(
      dir,
      true,
      `${HELLO}
on("authenticate", () => { throw new Error("should not call authenticate for oauth") })
on("session/new", () => {
  const err = new Error("Authentication required")
  err.code = -32000
  throw err
})`
    )
    expect(await lookAtAntigravity(launch(file))).toEqual({
      version: "1.5.31",
      signedIn: false,
      account: null,
      trouble: null,
      models: [],
    })
  })

  it("authenticates with gemini-api-key when GEMINI_API_KEY is set", async () => {
    const file = fakeAgent(
      dir,
      true,
      `${HELLO}
on("authenticate", (params) => {
  if (params.methodId !== "gemini-api-key") throw new Error("wrong method")
  return {}
})
on("session/new", () => ({
  sessionId: "probe-2",
  configOptions: ${JSON.stringify(CONFIG_OPTIONS)},
}))
on("session/close", () => ({}))`
    )
    expect(
      await lookAtAntigravity(launch(file, { GEMINI_API_KEY: "test-key" }))
    ).toMatchObject({
      signedIn: true,
      account: "API key",
      trouble: null,
    })
  })
})

describe("runAntigravity", () => {
  it("appends the guide in _meta, sets mode/model/thought_level, auto-allows own MCP tools, and forwards images", async () => {
    const record = path.join(dir, "record.json")
    const file = fakeAgent(
      dir,
      true,
      `import fs from "node:fs"
const seen = { args: argv, configs: [] }
on("initialize", () => ({ agentInfo: { name: "Antigravity ACP Server", version: "1.5.31" } }))
on("session/new", (params) => {
  seen.sessionNew = params
  return { sessionId: "s-agy" }
})
on("session/set_config_option", (params) => {
  seen.configs.push({ configId: params.configId, value: params.value })
  return {}
})
on("session/prompt", async (params) => {
  seen.prompt = params.prompt
  tell("session/update", {
    sessionId: "s-agy",
    update: {
      sessionUpdate: "tool_call",
      toolCallId: "t1",
      name: "call_mcp_tool",
      kind: "execute",
      status: "pending",
      title: "MCP Tool screenshot",
      rawInput: { ServerName: "viewport", ToolName: "screenshot", Arguments: { view: "front" } },
    },
  })
  seen.mcpPermission = await ask("session/request_permission", {
    sessionId: "s-agy",
    toolCall: {
      toolCallId: "t1",
      name: "call_mcp_tool",
      kind: "execute",
      rawInput: { ServerName: "viewport", ToolName: "screenshot", Arguments: { view: "front" } },
    },
    options: [
      { optionId: "allow", kind: "allow_once" },
      { optionId: "deny", kind: "reject_once" },
    ],
  })
  tell("session/update", {
    sessionId: "s-agy",
    update: {
      sessionUpdate: "tool_call_update",
      toolCallId: "t1",
      status: "completed",
    },
  })
  tell("session/update", {
    sessionId: "s-agy",
    update: {
      sessionUpdate: "tool_call",
      toolCallId: "t2",
      name: "run_command",
      kind: "execute",
      status: "completed",
      rawInput: { CommandLine: "python3 model.py" },
    },
  })
  tell("session/update", {
    sessionId: "s-agy",
    update: {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "Done." },
    },
  })
  fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify(seen))
  return { stopReason: "end_turn" }
})`
    )

    const fake = fakeTurn({
      cwd: dir,
      launch: launch(file),
      guide: "Build CAD models carefully.",
      manner: {
        ...antigravity,
        model: "gemini-4-neon",
        effort: "xhigh",
        access: "edits",
      },
      content: [
        { type: "text", text: "Check the front." },
        {
          type: "image",
          source: { type: "base64", media_type: "image/png", data: "AAAA" },
        },
      ],
      tools: {
        viewport: [
          {
            name: "screenshot",
            description: "",
            shape: {},
            run: async () => ({ content: [] }),
          },
        ],
      },
      served: { viewport: "http://127.0.0.1:9999/mcp" },
      describe: (name, input) => ({
        name: `Described ${name}`,
        detail: JSON.stringify(input),
      }),
    })

    await runAntigravity(fake.turn)

    const seen = JSON.parse(fs.readFileSync(record, "utf8"))
    expect(seen.args).toEqual(["acp"])
    expect(seen.sessionNew._meta).toEqual({
      antigravity: { systemPrompt: { append: "Build CAD models carefully." } },
    })
    expect(seen.configs).toEqual([
      { configId: "mode", value: "accept-edits" },
      { configId: "model", value: "gemini-4-neon" },
      { configId: "thought_level", value: "xhigh" },
    ])
    expect(seen.prompt).toEqual([
      { type: "text", text: "Check the front." },
      { type: "image", mimeType: "image/png", data: "AAAA" },
    ])
    // Own MCP tool was auto-allowed without prompting the user
    expect(seen.mcpPermission).toEqual({
      outcome: { outcome: "selected", optionId: "allow" },
    })
    expect(fake.asked).toEqual([])
    expect(fake.items()).toMatchObject([
      {
        kind: "tool",
        name: "Described mcp__viewport__screenshot",
        detail: '{"view":"front"}',
        state: "done",
      },
      {
        kind: "tool",
        name: "Run",
        detail: "python3 model.py",
        state: "done",
      },
      { kind: "assistant", text: "Done.", streaming: false },
    ])
  })

  it("passes --dangerously-skip-permissions in full access mode", async () => {
    const record = path.join(dir, "args.json")
    const file = fakeAgent(
      dir,
      true,
      `import fs from "node:fs"
fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify(argv))
on("initialize", () => ({ agentInfo: { version: "1.5.31" } }))
on("session/new", () => ({ sessionId: "s-full" }))
on("session/set_config_option", () => ({}))
on("session/prompt", () => ({ stopReason: "end_turn" }))`
    )
    const fake = fakeTurn({
      cwd: dir,
      launch: launch(file),
      manner: { ...antigravity, access: "full" },
    })
    await runAntigravity(fake.turn)
    expect(JSON.parse(fs.readFileSync(record, "utf8"))).toEqual([
      "acp",
      "--dangerously-skip-permissions",
    ])
  })
})
