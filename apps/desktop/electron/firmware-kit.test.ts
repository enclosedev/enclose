import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"

import {
  codeVersion,
  draftOf,
  FLAG_LIMITS,
  nextVersion,
  SEVERITIES,
} from "../shared/firmware-format"
import { sourceHash } from "./firmware"

// the kit's own script: plain JavaScript, so imported by its path
type Ini = Map<string, Map<string, string[]>>
type Pin = {
  signal: string
  pin: string
  code: string
  number: number | null
  net: string | null
  to: string[]
  notes: string[]
}
type PinMap = {
  chip: string
  part: string | null
  style: string
  pins: Pin[]
  unwired: string[]
}
type Kit = {
  benchProblems: (id: string, test: unknown) => string[]
  numberOf: <T>(text: string | null | undefined, otherwise: T) => number | T
  venvFailed: (output: string, missing?: boolean) => string
  compilerWanted: (platform: string) => string
  portHint: (output: string, platform: string) => string
  benchOf: (
    dir: string
  ) => { file: string; id: string | null; test: unknown; problems: string[] }[]
  LIMITS: typeof FLAG_LIMITS
  SEVERITIES: string[]
  isVersion: (text: string) => boolean
  compareVersions: (a: string, b: string) => number
  stamp: (
    name: string,
    version: string,
    revision: string | null,
    hash: string,
    mapFor?: string | null
  ) => string
  buildVersion: (
    version: string,
    hash: string,
    releases: { version: string; sourceHash: string }[]
  ) => string
  nextVersion: (version: string) => string
  draftOf: (version: string) => string | null
  discardDraft: (dir: string, kept: string) => void
  stageRelease: (
    dir: string,
    release: {
      version: string
      files: { name: string; sha256: string }[]
    },
    env: string
  ) => { ok: true; dir: string } | { ok: false; why: string }
  parseIni: (text: string) => Ini
  envsOf: (ini: Ini) => string[]
  valueOf: (ini: Ini, env: string, key: string) => string[]
  pinned: (spec: string) => boolean
  unpinnedIn: (ini: Ini) => { section: string; key: string; spec: string }[]
  diagnosticsOf: (output: string) => {
    errors: {
      file: string | null
      line: number | null
      column: number | null
      message: string
    }[]
    more: number
    warnings: number
  }
  sizesOf: (output: string) => {
    ram: { used: number; total: number } | null
    flash: { used: number; total: number } | null
  }
  packagesOf: (output: string) => {
    platform: { name: string; version: string } | null
    packages: { name: string; version: string }[]
    libraries: { name: string; version: string }[]
  }
  testsOf: (report: unknown) => {
    passed: number
    failed: number
    errored: number
    cases: { name: string; status: string; message: string | null }[]
  }
  defectsOf: (output: string) => { severity: string }[] | null
  kindOf: (dir: string) => string
  copyIn: (from: string, to: string) => string[]
  pinOf: (
    names: string[],
    style: string
  ) => { name: string; code: string } | null
  pinMap: (circuit: unknown, chip: string, platform: string) => PinMap | null
  pinsHeader: (map: PinMap, board: string) => string
  flagProblems: (flag: object) => string[]
  slugOf: (text: string) => string
  rolledChangelog: (
    text: string,
    version: string,
    date: string
  ) => string | null
  sbomOf: (given: object) => {
    bomFormat: string
    serialNumber: string
    components: { type: string; name: string; version: string }[]
  }
  sourceFiles: (dir: string) => string[]
  sourceHash: (dir: string, tests?: boolean) => string
  boardRevision: (root: string, file: unknown) => string | null
  isOwnCode: (file: string) => boolean
  codeOf: (text: string) => string
  secretsOf: (text: string) => string[]
  LIBRARY_VERSION: string
  libraryNews: (from: string | null, to?: string) => string
  libraryLine: (
    code: string | null,
    flashed: { port: string; library?: string | null } | null,
    name: string
  ) => string | null
  patternProblems: (
    files: { file: string; text: string }[],
    tests: string[],
    ini?: string
  ) => {
    problems: {
      rule: string
      file: string
      line: number | null
      says: string
    }[]
    allowed: { rule: string; file: string; line: number; why: string }[]
  }
  MAIN_LINES: number
}
let kit: Kit
beforeAll(async () => {
  const file = path.join(import.meta.dirname, "../../../kit/firmware.mjs")
  kit = (await import(file)) as Kit
})

let dir: string
const write = (file: string, content = "") => {
  const full = path.join(dir, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "enclose-firmware-"))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("the kit and the app", () => {
  it("keep flags as short as each other, and as bad", () => {
    expect(kit.LIMITS).toEqual(FLAG_LIMITS)
    expect(kit.SEVERITIES).toEqual([...SEVERITIES])
  })
})

describe("versions", () => {
  it("go by Semantic Versioning", () => {
    expect(kit.isVersion("1.4.0")).toBe(true)
    expect(kit.isVersion("2.0.0-rc.1")).toBe(true)
    expect(kit.isVersion("1.4")).toBe(false)
    expect(kit.isVersion("v1.4.0")).toBe(false)
    const sorted = ["1.10.0", "1.2.0", "1.2.0-rc.1", "1.2.0-alpha", "0.9.9"]
    sorted.sort(kit.compareVersions)
    expect(sorted).toEqual([
      "0.9.9",
      "1.2.0-alpha",
      "1.2.0-rc.1",
      "1.2.0",
      "1.10.0",
    ])
  })

  it("call a build for its release, where it is one, and otherwise for the next", () => {
    const releases = [{ version: "1.4.0", sourceHash: "aaaa" }]
    expect(kit.buildVersion("1.4.0", "aaaa", releases)).toBe("1.4.0")
    const between = kit.buildVersion("1.4.0", "3f2a9c1b77", releases)
    expect(between).toBe("1.4.1-dev+3f2a9c1b")
    expect(kit.compareVersions(between, "1.4.0")).toBeGreaterThan(0)
    expect(kit.compareVersions(between, "1.4.1")).toBeLessThan(0)
    expect(kit.buildVersion("0.0.0", "beef0000", [])).toBe("0.0.1-dev+beef0000")
    // the latest of releases made from the same source
    expect(
      kit.buildVersion("1.4.1", "aaaa", [
        ...releases,
        { version: "1.4.1", sourceHash: "aaaa" },
      ])
    ).toBe("1.4.1")
  })
})

describe("stamp", () => {
  const hash = "3f2a9c1b".repeat(8)
  it("keeps a release's map by a path from the firmware's folder, whatever that is called", () => {
    // ${BUILD_DIR} is the whole path, split at a space in it ("Sound speaker"): ld lost it
    const flags = kit.stamp("talk-speaker", "0.0.2", "A", hash, "device")
    expect(flags).toContain("-Wl,-Map,.pio/build/device/firmware.map")
    expect(flags).not.toContain("BUILD_DIR")
  })
  it("keeps no map of a build that is not a release", () => {
    expect(kit.stamp("talk-speaker", "0.0.2-dev+3f2a9c1b", "A", hash)).not.toContain(
      "-Map"
    )
  })
})

describe("platformio.ini", () => {
  const INI = [
    "; a comment",
    "[platformio]",
    "default_envs = device",
    "",
    "[env]",
    "monitor_speed = 115200",
    "",
    "[env:device]",
    "platform = espressif32@8.0.0  ; pinned",
    "board = esp32dev",
    "lib_deps =",
    "  bblanchon/ArduinoJson@7.4.3",
    "  adafruit/Adafruit NeoPixel@^1.12.0",
    "  https://github.com/me/lib.git#v1.0.0",
    "  https://github.com/me/other.git",
    "",
    "[env:native]",
    "platform = native",
  ].join("\n")

  it("is read as PlatformIO reads it", () => {
    const ini = kit.parseIni(INI)
    expect(kit.envsOf(ini)).toEqual(["device", "native"])
    expect(kit.valueOf(ini, "device", "platform")).toEqual([
      "espressif32@8.0.0",
    ])
    expect(kit.valueOf(ini, "device", "monitor_speed")).toEqual(["115200"])
    expect(kit.valueOf(ini, "device", "lib_deps")).toHaveLength(4)
  })

  it("says what is not pinned to one version", () => {
    expect(kit.unpinnedIn(kit.parseIni(INI)).map((one) => one.spec)).toEqual([
      "adafruit/Adafruit NeoPixel@^1.12.0",
      "https://github.com/me/other.git",
      "native",
    ])
    for (const spec of [
      "espressif32@8.0.0",
      "platformio/espressif32 @ 8.0.0",
      "ArduinoJson@=7.4.3",
      "symlink://../shared",
      "https://github.com/me/lib.git#3f2a9c1",
    ])
      expect(kit.pinned(spec), spec).toBe(true)
    for (const spec of ["espressif32", "lib@~1.2.0", "lib@>=1.0", "lib@^2"])
      expect(kit.pinned(spec), spec).toBe(false)
  })
})

describe("what PlatformIO says", () => {
  it("is made into the errors, each once, and how many warnings", () => {
    const said = kit.diagnosticsOf(
      [
        "Compiling .pio/build/uno/src/main.cpp.o",
        "src/main.cpp:8:18: error: 'nope' was not declared in this scope",
        "src/main.cpp:3:1: warning: unused variable 'x'",
        "src/main.cpp:8:18: error: 'nope' was not declared in this scope",
        "\u001b[31msrc/a.c:2: fatal error: b.h: No such file or directory\u001b[0m",
        "main.cpp.o: in function `loop': undefined reference to `go()'",
      ].join("\n")
    )
    expect(said.errors).toEqual([
      {
        file: "src/main.cpp",
        line: 8,
        column: 18,
        message: "'nope' was not declared in this scope",
      },
      {
        file: "src/a.c",
        line: 2,
        column: null,
        message: "b.h: No such file or directory",
      },
      {
        file: null,
        line: null,
        column: null,
        message: "undefined reference to `go()'",
      },
    ])
    expect(said.warnings).toBe(1)
  })

  it("is made into how much of the chip a build takes", () => {
    expect(
      kit.sizesOf(
        [
          "RAM:   [=         ]   9.3% (used 190 bytes from 2048 bytes)",
          "Flash: [=         ]   5.0% (used 1624 bytes from 32256 bytes)",
        ].join("\n")
      )
    ).toEqual({
      ram: { used: 190, total: 2048 },
      flash: { used: 1624, total: 32256 },
    })
    expect(kit.sizesOf("Linking .pio/build/native/program")).toEqual({
      ram: null,
      flash: null,
    })
  })

  it("is made into what a build was made with", () => {
    expect(
      kit.packagesOf(
        [
          "Resolving uno dependencies...",
          "Platform atmelavr @ 5.3.0 (required: atmelavr @ 5.3.0)",
          "├── framework-arduino-avr @ 5.4.0 (required: platformio/framework-arduino-avr @ ~5.4.0)",
          "└── toolchain-atmelavr @ 1.70300.191015 (required: platformio/toolchain-atmelavr @ ~1.70300.0)",
          "",
          "Libraries",
          "└── ArduinoJson @ 7.4.2 (required: bblanchon/ArduinoJson @ 7.4.2)",
        ].join("\n")
      )
    ).toEqual({
      platform: { name: "atmelavr", version: "5.3.0" },
      packages: [
        { name: "framework-arduino-avr", version: "5.4.0" },
        { name: "toolchain-atmelavr", version: "1.70300.191015" },
      ],
      libraries: [{ name: "ArduinoJson", version: "7.4.2" }],
    })
  })

  it("is made into each test, a program that ended badly among them", () => {
    const tests = kit.testsOf({
      test_suites: [
        {
          env_name: "native",
          test_name: "test_steps",
          test_cases: [
            {
              name: "test_ok",
              status: "PASSED",
              source: { file: "t.c", line: 5 },
            },
            {
              name: "test_bad",
              status: "FAILED",
              message: "Expected 3 Was 2",
              source: { file: "t.c", line: 4 },
            },
            {
              name: "native:test_steps",
              status: "ERRORED",
              exception: "UnitTestError: Program received signal SIGHUP",
              source: null,
            },
          ],
        },
      ],
    })
    expect([tests.passed, tests.failed, tests.errored]).toEqual([1, 1, 1])
    expect(tests.cases[1].message).toBe("Expected 3 Was 2")
    expect(kit.testsOf(null).cases).toEqual([])
  })

  it("is made into cppcheck's defects, or nothing where it did not run", () => {
    expect(
      kit.defectsOf(
        'Checking device > cppcheck\n[{"env": "device", "defects": [{"severity": "HIGH", "message": "x", "file": "a.c", "line": 1}]}]'
      )
    ).toEqual([
      { severity: "high", message: "x", file: "a.c", line: 1, id: null },
    ])
    expect(kit.defectsOf("Error: nothing")).toBeNull()
  })
})

describe("kindOf", () => {
  it("says what a firmware brought in is, by its files", () => {
    const kinds: [string, string, string][] = [
      ["platformio.ini", "", "platformio"],
      ["blink.ino", "", "arduino"],
      [
        "CMakeLists.txt",
        "include($ENV{IDF_PATH}/tools/cmake/project.cmake)",
        "esp-idf",
      ],
      ["CMakeLists.txt", "find_package(Zephyr REQUIRED)", "zephyr"],
      ["CMakeLists.txt", "include(pico_sdk_import.cmake)", "pico-sdk"],
      ["board.ioc", "", "stm32cube"],
      ["Makefile", "all:", "make"],
    ]
    for (const [file, content, kind] of kinds) {
      fs.rmSync(dir, { recursive: true, force: true })
      fs.mkdirSync(dir)
      write(file, content)
      expect(kit.kindOf(dir), file).toBe(kind)
    }
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir)
    expect(kit.kindOf(dir)).toBe("unknown")
  })
})

describe("copyIn", () => {
  it("copies a firmware brought in through its links, as what they link to", () => {
    write("shared/backend.h", "#pragma once")
    write("sketch/sketch.ino", "void setup() {}")
    write("sketch/.pio/big.bin", "made again")
    fs.symlinkSync("../shared/backend.h", path.join(dir, "sketch/backend.h"))
    fs.symlinkSync("../shared", path.join(dir, "sketch/shared"))
    // a link back up the folder, and one to nothing
    fs.symlinkSync("..", path.join(dir, "sketch/up"))
    fs.symlinkSync("../shared/gone.h", path.join(dir, "sketch/gone.h"))
    fs.symlinkSync("self.h", path.join(dir, "sketch/self.h"))
    const to = path.join(dir, "copy")
    const skipped = kit.copyIn(path.join(dir, "sketch"), to)
    expect(fs.readFileSync(path.join(to, "backend.h"), "utf8")).toBe(
      "#pragma once"
    )
    expect(fs.lstatSync(path.join(to, "backend.h")).isSymbolicLink()).toBe(
      false
    )
    expect(fs.existsSync(path.join(to, "shared/backend.h"))).toBe(true)
    expect(fs.existsSync(path.join(to, ".pio"))).toBe(false)
    expect(fs.existsSync(path.join(to, "up/sketch"))).toBe(false)
    expect(skipped.sort()).toEqual([
      path.join(dir, "sketch/gone.h"),
      path.join(dir, "sketch/self.h"),
      path.join(dir, "sketch/up"),
    ])
  })
})

describe("pinMap", () => {
  const clock = () =>
    JSON.parse(
      fs.readFileSync(
        path.join(
          import.meta.dirname,
          "../../../examples/clock/pcb/build/main.circuit.json"
        ),
        "utf8"
      )
    ) as unknown

  it("gives the pins the board wires to the chip, named for where they go", () => {
    const map = kit.pinMap(clock(), "U1", "atmelmegaavr@1.9.0")!
    expect(map.part).toBe("ATTINY1616-SNR")
    const button = map.pins.find((one) => one.pin === "PA1")!
    expect(button).toMatchObject({
      signal: "SW1_PIN1",
      code: "PIN_PA1",
      number: 17,
      to: ["SW1.pin1"],
    })
    // power and ground are no pins to drive, and what goes nowhere is said apart
    expect(map.pins.map((one) => one.pin)).not.toContain("VDD")
    expect(map.unwired).toContain("PA4")
    // the programming pin, said to be minded, and each of its names once
    const updi = map.pins.find((one) => one.pin === "PA0")!
    expect(updi.notes).toEqual(["also N_RESET", "also UPDI"])
    expect(kit.pinMap(clock(), "U9", "atmelmegaavr")).toBeNull()
  })

  it("names a pin for its net, and an ESP32's strapping pins as such", () => {
    const circuit = [
      {
        type: "source_component",
        source_component_id: "c0",
        name: "U1",
        manufacturer_part_number: "ESP32-WROOM-32E",
      },
      { type: "source_component", source_component_id: "c1", name: "D1" },
      {
        type: "source_port",
        source_component_id: "c0",
        name: "IO12",
        pin_number: 14,
        port_hints: ["IO12", "pin14"],
        subcircuit_connectivity_map_key: "n1",
      },
      {
        type: "source_port",
        source_component_id: "c0",
        name: "GND",
        pin_number: 1,
        port_hints: ["GND"],
        subcircuit_connectivity_map_key: "n2",
      },
      {
        type: "source_port",
        source_component_id: "c1",
        name: "anode",
        subcircuit_connectivity_map_key: "n1",
      },
      {
        type: "source_net",
        name: "LED",
        subcircuit_connectivity_map_key: "n1",
      },
      {
        type: "source_net",
        name: "GND",
        is_ground: true,
        subcircuit_connectivity_map_key: "n2",
      },
    ]
    const map = kit.pinMap(circuit, "U1", "espressif32@8.0.0")!
    expect(map.pins).toHaveLength(1)
    expect(map.pins[0]).toMatchObject({
      signal: "LED",
      code: "12",
      net: "LED",
      to: ["D1.anode"],
    })
    expect(map.pins[0].notes[0]).toMatch(/strapping pin/)
    const header = kit.pinsHeader(map, "pcb/main.circuit.tsx")
    expect(header).toContain("#pragma once")
    expect(header).toMatch(
      /#define PIN_LED 12 {2}\/\/ pin 14, IO12: net LED, D1\.anode; a strapping pin/
    )
  })

  it("names pins as each family's code does", () => {
    expect(kit.pinOf(["GPIO4"], "number")).toEqual({ name: "GPIO4", code: "4" })
    expect(kit.pinOf(["GP4"], "number")).toEqual({ name: "GP4", code: "4" })
    expect(kit.pinOf(["PA5"], "name")).toEqual({ name: "PA5", code: "PA5" })
    expect(kit.pinOf(["PA5"], "megaavr")).toEqual({
      name: "PA5",
      code: "PIN_PA5",
    })
    expect(kit.pinOf(["P0_13"], "nrf")).toEqual({
      name: "P0_13",
      code: "NRF_GPIO_PIN_MAP(0, 13)",
    })
    expect(kit.pinOf(["VDD", "GND"], "number")).toBeNull()
  })
})

describe("flags", () => {
  const good = {
    title: "Move the LED off GPIO12",
    why: "That pin picks the boot mode: the board may not start.",
    severity: "breaks",
    board: "move 1 trace",
    firmware: null,
  }

  it("are kept to a glance", () => {
    expect(kit.flagProblems(good)).toEqual([])
    expect(
      kit.flagProblems({
        ...good,
        title: "Please move the LED off of GPIO12 now",
      })
    ).toEqual(["The title is 6 words at most."])
    expect(kit.flagProblems({ ...good, why: "x".repeat(101) })).toHaveLength(1)
    expect(kit.flagProblems({ ...good, severity: "bad" })).toHaveLength(1)
    expect(kit.flagProblems({ ...good, board: "" })).toHaveLength(1)
    expect(
      kit.flagProblems({
        ...good,
        firmware: "a way round it in firmware that goes on far too long",
      })
    ).toHaveLength(1)
    // and what it is about at length, for the user coming back to it, a few sentences
    expect(
      kit.flagProblems({ ...good, detail: "The LED is on GPIO12. ".repeat(20) })
    ).toEqual([])
    expect(kit.flagProblems({ ...good, detail: "x".repeat(601) })).toEqual([
      "The detail is a few sentences, 600 characters at most.",
    ])
    expect(kit.slugOf("Move the LED off GPIO12!")).toBe(
      "move-the-led-off-gpio12"
    )
  })
})

describe("rolledChangelog", () => {
  const LOG = [
    "# Changelog",
    "",
    "## [Unreleased]",
    "",
    "### Fixed",
    "",
    "- The button no longer misses quick presses.",
    "",
    "## [1.0.0] - 2026-10-01",
    "",
    "- First.",
  ].join("\n")

  it("makes what is unreleased the release's, and leaves Unreleased empty above it", () => {
    expect(kit.rolledChangelog(LOG, "1.0.1", "2026-11-17")).toBe(
      [
        "# Changelog",
        "",
        "## [Unreleased]",
        "",
        "## [1.0.1] - 2026-11-17",
        "",
        "### Fixed",
        "",
        "- The button no longer misses quick presses.",
        "",
        "## [1.0.0] - 2026-10-01",
        "",
        "- First.",
      ].join("\n")
    )
  })

  it("makes nothing where nothing is unreleased", () => {
    const rolled = kit.rolledChangelog(LOG, "1.0.1", "2026-11-17")!
    expect(kit.rolledChangelog(rolled, "1.0.2", "2026-11-18")).toBeNull()
    expect(kit.rolledChangelog("# Changelog", "1.0.0", "2026-11-17")).toBeNull()
  })
})

describe("sbomOf", () => {
  it("lists what a release was built with, as CycloneDX has it", () => {
    const given = {
      name: "main",
      version: "1.0.0",
      at: "2026-11-17T00:00:00.000Z",
      platform: { name: "atmelavr", version: "5.3.0" },
      packages: [
        { name: "framework-arduino-avr", version: "5.4.0" },
        { name: "toolchain-atmelavr", version: "1.70300.191015" },
      ],
      libraries: [{ name: "ArduinoJson", version: "7.4.2", license: "MIT" }],
    }
    const sbom = kit.sbomOf(given)
    expect(sbom.bomFormat).toBe("CycloneDX")
    expect(sbom.components.map((one) => [one.type, one.name])).toEqual([
      ["platform", "atmelavr"],
      ["framework", "framework-arduino-avr"],
      ["library", "toolchain-atmelavr"],
      ["library", "ArduinoJson"],
    ])
    // the same release, the same document
    expect(kit.sbomOf(given).serialNumber).toBe(sbom.serialNumber)
  })
})

describe("sourceHash", () => {
  it("is of what the firmware is built from, and of nothing else", () => {
    write("platformio.ini", "[env:device]\n")
    write("src/main.cpp", "int main() {}\n")
    write("include/enclose/pins.h", "#pragma once\n")
    write("lib/steps/src/steps.c", "")
    write("test/test_steps/test_main.c", "")
    write("CHANGELOG.md", "# Changelog\n")
    write("build/build.json", "{}")
    write(".pio/build/device/firmware.bin", "")
    expect(kit.sourceFiles(dir)).toEqual([
      "include/enclose/pins.h",
      "lib/steps/src/steps.c",
      "platformio.ini",
      "src/main.cpp",
    ])
    const before = kit.sourceHash(dir)
    write("CHANGELOG.md", "# Changelog\n\n- More.\n")
    const tested = kit.sourceHash(dir, true)
    write("test/test_steps/test_main.c", "// more")
    expect(kit.sourceHash(dir)).toBe(before)
    // a run of the tests is of the tests as well
    expect(kit.sourceHash(dir, true)).not.toBe(tested)
    write("src/main.cpp", "int main() { return 1; }\n")
    expect(kit.sourceHash(dir)).not.toBe(before)
  })
})

describe("a draft", () => {
  it("is the version after the last release, as the kit and the app both call it", () => {
    expect(kit.nextVersion("1.4.0")).toBe("1.4.1")
    expect(kit.nextVersion("0.0.0")).toBe("0.0.1")
    expect(kit.draftOf("1.4.1-dev+3f2a9c1b")).toBe("1.4.1")
    expect(kit.draftOf("1.4.1")).toBeNull()
    expect(kit.draftOf("2.0.0-rc.1")).toBeNull()
    for (const version of ["0.0.0", "1.4.0", "2.0.0-rc.1"])
      expect(nextVersion(version)).toBe(kit.nextVersion(version))
    for (const version of ["1.4.1-dev+3f2a9c1b", "1.4.1", "2.0.0-rc.1"])
      expect(draftOf(version)).toBe(kit.draftOf(version))
    const releases = [
      {
        version: "1.4.0",
        sourceHash: "aaaa",
        at: "",
        compatible: [],
        files: [],
      },
    ]
    for (const hash of ["aaaa", "3f2a9c1b77"])
      expect(codeVersion("1.4.0", hash, releases)).toBe(
        kit.buildVersion("1.4.0", hash, releases)
      )
  })

  it("is told from a release by the same hash of the code, in the app as in the kit", () => {
    write("platformio.ini", "[env:device]\n")
    write("src/main.cpp", "int main() {}\n")
    write("src/.hidden", "not it")
    write("include/config.h", "#pragma once\n")
    write("lib/steps/src/steps.c", "// steps")
    write("boards/mine.json", "{}")
    write("partitions.csv", "nvs,data\n")
    write("test/test_steps/test_main.c", "")
    expect(sourceHash(dir)).toBe(kit.sourceHash(dir))
    write("src/main.cpp", "int main() { return 1; }\n")
    expect(sourceHash(dir)).toBe(kit.sourceHash(dir))
  })

  it("is given up for the code its release kept, and kept aside itself", () => {
    write("platformio.ini", "[env:device]\n")
    write("src/main.cpp", "int main() {}\n")
    write("lib/steps/steps.h", "// steps")
    write("test/test_steps/test_main.cpp", "// tests")
    write("CHANGELOG.md", "# Changelog\n\n## [1.0.0]\n")
    const released = kit.sourceHash(dir)
    // as a release keeps it
    const kept = path.join(dir, "releases/1.0.0/source")
    for (const file of [
      "platformio.ini",
      "src/main.cpp",
      "lib/steps/steps.h",
      "test/test_steps/test_main.cpp",
      "CHANGELOG.md",
    ]) {
      fs.mkdirSync(path.dirname(path.join(kept, file)), { recursive: true })
      fs.copyFileSync(path.join(dir, file), path.join(kept, file))
    }
    // the draft: a file changed, one added in a folder of its own, one taken away
    write("src/main.cpp", "int main() { return 1; }\n")
    write("lib/tried/tried.h", "// tried")
    fs.rmSync(path.join(dir, "lib/steps/steps.h"))
    write("include/secrets.h", '#define WIFI "mine"\n')
    write("CHANGELOG.md", "# Changelog\n\n- Tried.\n")
    write("build/build.json", "{}")

    kit.discardDraft(dir, kept)
    const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf8")
    expect(read("src/main.cpp")).toBe("int main() {}\n")
    expect(read("lib/steps/steps.h")).toBe("// steps")
    expect(read("CHANGELOG.md")).toBe("# Changelog\n\n## [1.0.0]\n")
    expect(fs.existsSync(path.join(dir, "lib/tried"))).toBe(false)
    // the user's own is neither kept by a release nor taken away for one
    expect(read("include/secrets.h")).toBe('#define WIFI "mine"\n')
    expect(read("build/build.json")).toBe("{}")
    fs.rmSync(path.join(dir, "include/secrets.h"))
    expect(kit.sourceHash(dir)).toBe(released)
    // the draft, kept until the next is given up
    expect(read("build/discarded/src/main.cpp")).toBe(
      "int main() { return 1; }\n"
    )
    expect(read("build/discarded/lib/tried/tried.h")).toBe("// tried")
    expect(read("build/discarded/CHANGELOG.md")).toContain("Tried")
    expect(fs.existsSync(path.join(dir, "build/discarded/include"))).toBe(false)
  })
})

describe("a release written to a board", () => {
  it("is its own files as they were kept, and nothing that has changed since", () => {
    write("releases/1.0.0/firmware.bin", "the program")
    write(".pio/build/project.checksum", "mark")
    const sha256 = createHash("sha256").update("the program").digest("hex")
    const release = {
      version: "1.0.0",
      files: [{ name: "firmware.bin", sha256 }],
    }
    const staged = kit.stageRelease(dir, release, "device")
    expect(staged).toEqual({ ok: true, dir: path.join(dir, ".pio/release") })
    const at = path.join(dir, ".pio/release")
    expect(fs.readFileSync(path.join(at, "device/firmware.bin"), "utf8")).toBe(
      "the program"
    )
    // marked as the project's, so that PlatformIO leaves it as it is
    expect(fs.readFileSync(path.join(at, "project.checksum"), "utf8")).toBe(
      "mark"
    )

    // changed since it was released: not written
    write("releases/1.0.0/firmware.bin", "another program")
    expect(kit.stageRelease(dir, release, "device").ok).toBe(false)
    expect(fs.existsSync(path.join(at, "device/firmware.bin"))).toBe(false)
    // lost, or a release that kept nothing
    fs.rmSync(path.join(dir, "releases/1.0.0/firmware.bin"))
    expect(kit.stageRelease(dir, release, "device").ok).toBe(false)
    expect(
      kit.stageRelease(dir, { version: "1.0.0", files: [] }, "device").ok
    ).toBe(false)
  })
})

describe("a firmware's tests for the board", () => {
  it("say what is wrong with a test's file, as the app reads it", () => {
    const right = {
      name: "Cycle the LED",
      about: "Red, green, then blue",
      send: ["led cycle"],
      until: "led: done",
    }
    expect(kit.benchProblems("led", right)).toEqual([])
    expect(
      kit.benchProblems("tone", {
        name: "Tone",
        about: "A tone",
        run: ["{python}", "tone.py"],
        watch: false,
      })
    ).toEqual([])
    expect(kit.benchProblems("watch", right)[0]).toContain("the app's own")
    expect(
      kit.benchProblems("x", { name: "X", about: "y", send: ["a"], run: ["b"] })
    ).toEqual([
      "It both sends to the board and runs a script: one or the other.",
    ])
    expect(kit.benchProblems("x", { name: "X", about: "y" })[0]).toContain(
      "neither sends"
    )
    expect(kit.benchProblems("x", { ...right, seconds: 601 })).toEqual([
      "seconds is a number from 1 to 600.",
    ])
  })

  it("keep what a script test runs in bench/", () => {
    const script = (run: string[]) =>
      kit.benchProblems("tone", { name: "Tone", about: "A tone", run })
    const outside =
      "A word of run goes outside bench/ (..): keep what a test runs in bench/."
    expect(script(["{python}", "tone.py"])).toEqual([])
    expect(script(["{python}", "tools/tone.py", "--to", "a..b"])).toEqual([])
    expect(script(["{python}", "../x.py"])).toEqual([outside])
    expect(script(["{python}", "a/../../b"])).toEqual([outside])
    expect(script(["..", "x"])).toEqual([outside])
    expect(script(["{python}", "a\\..\\b.py"])).toEqual([outside])
  })

  it("are read from bench/, with a file's name that the app would leave out", () => {
    fs.mkdirSync(path.join(dir, "bench"))
    fs.writeFileSync(
      path.join(dir, "bench", "led.json"),
      JSON.stringify({ name: "LED", about: "a", send: ["led"] })
    )
    fs.writeFileSync(path.join(dir, "bench", "Bad Name.json"), "{}")
    fs.writeFileSync(path.join(dir, "bench", "tone.py"), "print(1)")
    const tests = kit.benchOf(dir)
    expect(tests.map((one) => [one.file, one.problems.length > 0])).toEqual([
      ["Bad Name.json", true],
      ["led.json", false],
    ])
    expect(tests[0].problems[0]).toContain("the app leaves it out")
  })
})

describe("boardRevision", () => {
  it("is the board's own, as its small file in pcb/ says, and nothing where it says none", () => {
    write("pcb/main.board.json", JSON.stringify({ revision: "B" }))
    write("pcb/led.board.json", JSON.stringify({ revision: "the second" }))
    expect(kit.boardRevision(dir, "pcb/main.circuit.tsx")).toBe("B")
    expect(kit.boardRevision(dir, "pcb/led.circuit.tsx")).toBeNull()
    expect(kit.boardRevision(dir, "pcb/none.circuit.tsx")).toBeNull()
    expect(kit.boardRevision(dir, 3)).toBeNull()
  })
})

describe("the Enclose pattern", () => {
  const rules = (text: string, file = "src/button.cpp", tests: string[] = []) =>
    kit
      .patternProblems([{ file, text }], tests)
      .problems.map((one) => `${one.rule}:${one.line ?? "-"}`)

  it("holds only the firmware's own code to it", () => {
    expect(kit.isOwnCode("src/main.cpp")).toBe(true)
    expect(kit.isOwnCode("lib/talk/talk.h")).toBe(true)
    expect(kit.isOwnCode("lib/enclose/src/enclose/loop.cpp")).toBe(false)
    expect(kit.isOwnCode("include/enclose/pins.h")).toBe(false)
    expect(kit.isOwnCode("test/test_talk/test_main.cpp")).toBe(false)
    expect(kit.isOwnCode("src/notes.md")).toBe(false)
  })

  it("reads code, not what comments and strings say", () => {
    const code = kit.codeOf(
      'a(); // delay(5)\nlog("sprintf(x)"); /* gets(\n */ b();'
    )
    expect(code).not.toMatch(/delay|sprintf|gets/)
    expect(code.split("\n")).toHaveLength(3)
    expect(rules('// delay(100) was here\nputs("delay(1)");')).toEqual([])
  })

  it("finds waiting, unbounded writes, pins by number and loops that only wait", () => {
    expect(
      rules(
        [
          "delay(500);",
          'sprintf(line, "%d", n);',
          'snprintf(line, sizeof line, "%d", n);',
          "digitalWrite(12, HIGH);",
          "digitalWrite(PIN_LED, HIGH);",
          "while (WiFi.status() != WL_CONNECTED) {}",
          "while (!ready());",
          "do { n++; } while (n < 3);",
          "while (Serial.available()) read();",
        ].join("\n")
      )
    ).toEqual([
      "delay:1",
      "unbounded:2",
      "pin-number:4",
      "busy-wait:6",
      "busy-wait:7",
    ])
  })

  it("says when a firmware is behind the app's library, and what it would bring", () => {
    const now = kit.LIBRARY_VERSION
    expect(kit.libraryLine(now, null, "main")).toBeNull()
    expect(
      kit.libraryLine(now, { port: "COM3", library: now }, "main")
    ).toBeNull()
    // its code behind, or the board, which was written before flashes said which
    const code = kit.libraryLine("1.2.0", null, "main")!
    expect(code).toContain("1.2.0 in its code")
    expect(code).toContain("secrets")
    expect(code).toContain("Ask the user whether to move main on")
    const board = kit.libraryLine(now, { port: "COM3" }, "main")!
    expect(board).toContain("one before 1.3.0 on the board last written (COM3)")
    expect(kit.libraryNews("1.2.0", "1.3.0")).toMatch(/^1\.3\.0: secrets/)
    expect(kit.libraryNews("1.3.0", "1.3.0")).toBe("")
  })

  it("keeps secrets out of the code", () => {
    expect(
      rules(
        [
          '#include "secrets.h"',
          "#include <config/secret.hpp>",
          '// #include "secrets.h", as it was',
          'const char* ssid = enclose::secret("WIFI_SSID");',
          'const char* key = enclose::secret("wifi key");',
          'Serial.printf("pw %s", enclose::secret("WIFI_PASSWORD"));',
          'ENCLOSE_INFO("wifi", "%u long", strlen(enclose::secret("WIFI_SSID")));',
        ].join("\n")
      )
    ).toEqual([
      "secret-in-code:1",
      "secret-in-code:2",
      "secret-name:5",
      "secret-shown:6",
    ])
    expect(
      kit.secretsOf(
        'enclose::secret("WIFI_SSID"); enclose::secret( "API_KEY" ); enclose::secret("WIFI_SSID");'
      )
    ).toEqual(["API_KEY", "WIFI_SSID"])
  })

  it("finds the chip's debug log turned up where secrets are read", () => {
    const debug = (code: string, ini: string) =>
      kit
        .patternProblems([{ file: "src/wifi.cpp", text: code }], [], ini)
        .problems.filter((one) => one.rule === "secret-debug")
        .map((one) => `${one.file}:${one.line}`)
    const reads = 'const char* p = enclose::secret("WIFI_PASSWORD");'
    const ini = "[env:esp32]\nbuild_flags =\n  -DCORE_DEBUG_LEVEL=5\n"
    expect(debug(reads, ini)).toEqual(["platformio.ini:3"])
    expect(debug(reads, "build_flags = -DCORE_DEBUG_LEVEL=2")).toEqual([])
    expect(debug(reads, "; -DCORE_DEBUG_LEVEL=5")).toEqual([])
    // (a firmware with no secrets may log as it likes)
    expect(debug("int x = 1;", ini)).toEqual([])
  })

  it("lets a line off a rule only with why", () => {
    expect(
      rules(
        "// enclose: allow delay: the codec needs 5 ms to wake, once\ndelay(5);"
      )
    ).toEqual([])
    const { allowed } = kit.patternProblems(
      [
        {
          file: "src/codec.cpp",
          text: "delay(5); // enclose: allow delay - wakes the codec",
        },
      ],
      []
    )
    expect(allowed).toEqual([
      { rule: "delay", file: "src/codec.cpp", line: 1, why: "wakes the codec" },
    ])
    expect(rules("delay(5); // enclose: allow delay")).toEqual(["delay:1"])
    expect(
      rules("delay(5); // enclose: allow pin-number: not this one")
    ).toEqual(["delay:1"])
  })

  it("keeps main to making the modules, logic tested, and names in lower case", () => {
    const long = Array.from(
      { length: kit.MAIN_LINES + 1 },
      (_, i) => `int a${i};`
    ).join("\n")
    expect(rules(long, "src/main.cpp")).toEqual(["main:-"])
    expect(rules(long, "src/talk.cpp")).toEqual([])
    expect(rules("int x;", "lib/talk/talk.cpp")).toEqual(["untested:-"])
    expect(rules("int x;", "lib/talk/talk.cpp", ["test_talk"])).toEqual([])
    expect(rules("int x;", "src/PushButton.cpp")).toEqual(["file-name:-"])
  })
})

describe("what the command line says", () => {
  it("takes a number only where it is one, and otherwise what it would be", () => {
    expect(kit.numberOf("5", 10)).toBe(5)
    expect(kit.numberOf("2.5", 10)).toBe(2.5)
    expect(kit.numberOf("abc", 10)).toBe(10)
    expect(kit.numberOf("", 10)).toBe(10)
    expect(kit.numberOf("  ", 10)).toBe(10)
    expect(kit.numberOf(null, 10)).toBe(10)
    expect(kit.numberOf(undefined, 10)).toBe(10)
    expect(kit.numberOf("Infinity", 10)).toBe(10)
  })
})

describe("what this computer lacks", () => {
  it("names python3-venv where Debian's python3 has no ensurepip", () => {
    const said =
      "The virtual environment was not created successfully because ensurepip is not\navailable.  On Debian/Ubuntu systems, you need to install the python3-venv\npackage using the following command.\n\n    apt install python3.12-venv\n\nFailing command: /home/u/.platformio/enclose/bin/python3"
    expect(kit.venvFailed(said)).toContain("sudo apt install python3-venv")
    expect(kit.venvFailed(said)).toContain("ensurepip is not")
    expect(kit.venvFailed("something else")).not.toContain("apt")
    expect(kit.venvFailed("spawn python3 ENOENT", true)).toContain(
      "no python3 on the PATH"
    )
  })

  it("names the compiler to install, for each system", () => {
    expect(kit.compilerWanted("linux")).toContain("build-essential")
    expect(kit.compilerWanted("linux")).toContain("gcc-c++")
    expect(kit.compilerWanted("linux")).toContain("base-devel")
    expect(kit.compilerWanted("darwin")).toContain("xcode-select --install")
  })

  it("says how to get at the board's port, on Linux only", () => {
    const denied =
      "could not open port /dev/ttyUSB0: [Errno 13] Permission denied: '/dev/ttyUSB0'"
    expect(kit.portHint(denied, "linux")).toContain("usermod -aG dialout")
    expect(kit.portHint(denied, "linux")).toContain("brltty")
    expect(kit.portHint(denied, "darwin")).toBe("")
    expect(kit.portHint("could not open port: no such file", "linux")).toBe("")
  })
})
