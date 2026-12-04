import { describe, expect, it } from "vitest"

import {
  redactSecrets,
  secretAnswerOf,
  secretChunks,
  secretNameProblem,
  secretsInCode,
  secretsPlan,
  secretValueProblem,
} from "./secrets-format"

describe("secrets", () => {
  it("takes a name as the board does", () => {
    expect(secretNameProblem("WIFI_PASSWORD")).toBeNull()
    expect(secretNameProblem("K")).toBeNull()
    expect(secretNameProblem("wifi")).toMatch(/capital/)
    expect(secretNameProblem("_KEY")).toMatch(/capital/)
    expect(secretNameProblem("A_NAME_TOO_LONG_")).toMatch(/15 at most/)
    expect(secretNameProblem("KEY NAME")).not.toBeNull()
  })

  it("takes a value the board can keep", () => {
    expect(secretValueProblem("hunter2")).toBeNull()
    expect(secretValueProblem("")).toMatch(/nothing/)
    expect(secretValueProblem("a\0b")).toMatch(/0 byte/)
    expect(secretValueProblem("x".repeat(2048))).toBeNull()
    expect(secretValueProblem("é".repeat(1025))).toMatch(/2050 bytes/)
  })

  it("sends a value in hex, 32 bytes a line", () => {
    expect(secretChunks("hi")).toEqual(["6869"])
    const long = secretChunks("x".repeat(70))
    expect(long.map((one) => one.length)).toEqual([64, 64, 12])
    expect(secretChunks("é")).toEqual(["c3a9"])
  })

  it("finds the secrets code reads", () => {
    expect(
      secretsInCode([
        'const char* p = enclose::secret("WIFI_PASSWORD");',
        'join(enclose::secret( "WIFI_SSID" ), enclose::secret("WIFI_PASSWORD"));',
        "secret(name); // enclose::secret(name) by a variable is not found",
      ])
    ).toEqual(["WIFI_PASSWORD", "WIFI_SSID"])
  })

  it("puts secrets out of what a board says", () => {
    expect(
      redactSecrets("joining home with hunter2!, hunter2! again", [
        "hunter2!",
        "abc",
      ])
    ).toBe("joining home with [secret], [secret] again")
    // (the longer first, where one holds another)
    expect(redactSecrets("key-12345678", ["12345678", "key-12345678"])).toBe(
      "[secret]"
    )
    // (a key over lines, said a line at a time; one pasted with a space after it)
    const key =
      "-----BEGIN KEY-----\nMIIBVgIBADANBgkq\nhkiG9w0=\n-----END KEY-----"
    expect(redactSecrets("key line: MIIBVgIBADANBgkq", [key])).toBe(
      "key line: [secret]"
    )
    expect(redactSecrets("hkiG9w0= then", [key])).toBe("[secret] then")
    expect(redactSecrets("joined with hunter22", ["hunter22 "])).toBe(
      "joined with [secret]"
    )
  })

  it("reads what the board answers", () => {
    expect(secretAnswerOf("enclose-secret has WIFI_SSID\r")).toEqual({
      kind: "has",
      name: "WIFI_SSID",
    })
    // (as a board said it before 1.3.0 was out: the hash let go)
    expect(secretAnswerOf("enclose-secret has WIFI_SSID 0a1b2c3d")).toEqual({
      kind: "has",
      name: "WIFI_SSID",
    })
    expect(secretAnswerOf("enclose-secret listed 2 talk-speaker")).toEqual({
      kind: "listed",
      count: 2,
      firmware: "talk-speaker",
    })
    expect(secretAnswerOf("enclose-secret listed 2")).toEqual({
      kind: "listed",
      count: 2,
      firmware: null,
    })
    expect(secretAnswerOf("enclose-secret ok")).toEqual({ kind: "ok" })
    expect(secretAnswerOf("enclose-secret no that is not hex")).toEqual({
      kind: "no",
      why: "that is not hex",
    })
    expect(secretAnswerOf("enclose-secret restarting")).toEqual({
      kind: "restarting",
    })
    expect(secretAnswerOf("[I] wifi: joined")).toBeNull()
    expect(secretAnswerOf("enclose-secret has wifi 0a1b2c3d")).toBeNull()
  })

  it("sends all that is kept, and takes away only what the user did", () => {
    expect(
      secretsPlan(
        ["WIFI_SSID", "OLD_KEY", "TOKEN", "UNKNOWN"],
        { WIFI_SSID: "home", TOKEN: "new", API_KEY: "k" },
        ["OLD_KEY", "TOKEN"]
      )
    ).toEqual({
      set: ["API_KEY", "TOKEN", "WIFI_SSID"],
      erase: ["OLD_KEY"],
    })
    // (with nothing kept at all, as when the file is lost, nothing is taken off)
    expect(secretsPlan(["WIFI_SSID"], {}, [])).toEqual({ set: [], erase: [] })
  })
})
