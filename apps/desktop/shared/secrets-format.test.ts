import { describe, expect, it } from "vitest"

import {
  secretAnswerOf,
  secretChunks,
  secretHash,
  secretNameProblem,
  secretsInCode,
  secretsPlan,
  secretValueProblem,
} from "./secrets-format"

describe("secrets", () => {
  it("hashes a value as the board does", () => {
    // (the same as the library's own tests: FNV-1a, 32 bits)
    expect(secretHash("")).toBe("811c9dc5")
    expect(secretHash("a")).toBe("e40c292c")
    expect(secretHash("é")).not.toBe(secretHash("e"))
  })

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

  it("reads what the board answers", () => {
    expect(secretAnswerOf("enclose-secret has WIFI_SSID 0a1b2c3d\r")).toEqual({
      kind: "has",
      name: "WIFI_SSID",
      hash: "0a1b2c3d",
    })
    expect(secretAnswerOf("enclose-secret listed 2")).toEqual({
      kind: "listed",
      count: 2,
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

  it("sends only what differs, and takes away what is not kept", () => {
    expect(
      secretsPlan(
        {
          WIFI_SSID: secretHash("home"),
          OLD_KEY: "00000000",
          TOKEN: "ffffffff",
        },
        { WIFI_SSID: "home", TOKEN: "new", API_KEY: "k" }
      )
    ).toEqual({
      set: ["API_KEY", "TOKEN"],
      same: ["WIFI_SSID"],
      erase: ["OLD_KEY"],
    })
  })
})
