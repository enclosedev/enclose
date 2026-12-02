import { describe, expect, it } from "vitest"

import type { ThreadItem } from "@shared/api"
import { aboutDone, aboutSaid, aboutTurn, type Things } from "./about"

const things: Things = {
  firmware: [{ name: "talk-speaker", board: "main" }],
  boards: [
    { id: "main", name: "Main board" },
    { id: "led", name: "LED board" },
  ],
}
const two: Things = {
  ...things,
  firmware: [...things.firmware, { name: "blink", board: "led" }],
}
const firmware = (name: string) => ({ kind: "firmware", name })
const board = (name: string) => ({ kind: "board", name })

describe("what a message is about", () => {
  it("is a firmware it names, or speaks of where there is one to mean", () => {
    expect(aboutSaid("why does talk-speaker reboot?", null, two)).toEqual(
      firmware("talk-speaker")
    )
    expect(aboutSaid("Flash it again please", null, things)).toEqual(
      firmware("talk-speaker")
    )
    expect(aboutSaid("can the firmware dim the LEDs?", null, things)).toEqual(
      firmware("talk-speaker")
    )
    // of two, the one of the board the message was written of: by its id or its name
    expect(aboutSaid("flash the draft", "led", two)).toEqual(firmware("blink"))
    expect(aboutSaid("flash the draft", "Main board", two)).toEqual(
      firmware("talk-speaker")
    )
    // no telling which of two
    expect(aboutSaid("update the firmware", null, two)).toBeNull()
    // a name that is part of a longer word is not it
    expect(aboutSaid("the talk-speaker-old one", null, two)).toBeNull()
  })

  it("is otherwise the board it was written of, or names: and else the model", () => {
    expect(aboutSaid("move J3 to the edge", "main", things)).toEqual(
      board("main")
    )
    expect(aboutSaid("is the led board done?", null, things)).toEqual(
      board("led")
    )
    expect(
      aboutSaid("export the gerbers", null, {
        ...things,
        boards: [things.boards[0]],
      })
    ).toEqual(board("main"))
    expect(aboutSaid("make the base 2 mm taller", null, things)).toBeNull()
    expect(aboutSaid("flash it", null, { firmware: [], boards: [] })).toBeNull()
  })
})

describe("what a thing the agent did is about", () => {
  it("is the firmware or board whose files it names, the last of several", () => {
    expect(aboutDone("firmware/talk-speaker/src/main.cpp", things)).toEqual(
      firmware("talk-speaker")
    )
    expect(
      aboutDone("cd firmware/talk-speaker && pio run -e device", things)
    ).toEqual(firmware("talk-speaker"))
    expect(aboutDone("pcb/main.circuit.tsx", things)).toEqual(board("main"))
    expect(aboutDone("ls pcb/build/led.circuit.json", things)).toEqual(
      board("led")
    )
    expect(
      aboutDone(
        "grep -n GPIO pcb/main.circuit.tsx firmware/talk-speaker/include/pins.h",
        things
      )
    ).toEqual(firmware("talk-speaker"))
    // another project's, the app's own guide, and its library are none of these
    expect(
      aboutDone("ls firmware/ && cat /app/kit/firmware.md", things)
    ).toBeNull()
    expect(
      aboutDone("cat ../mic/firmware/talk-mic/firmware.json", things)
    ).toBeNull()
    expect(aboutDone("ls kit/firmware-lib/enclose/src", things)).toBeNull()
    expect(aboutDone("model.py", things)).toBeNull()
  })

  it("is the one the app's own script was run on", () => {
    expect(
      aboutDone('node "/app/kit/firmware.mjs" build talk-speaker', two)
    ).toEqual(firmware("talk-speaker"))
    expect(
      aboutDone("node kit/firmware.mjs flash blink --release 1.0.0", two)
    ).toEqual(firmware("blink"))
    // (the only one there is, where none is named)
    expect(aboutDone("node /app/kit/firmware.mjs check", things)).toEqual(
      firmware("talk-speaker")
    )
    expect(aboutDone("node /app/kit/firmware.mjs check", two)).toBeNull()
    expect(aboutDone("node /app/kit/board.mjs build led", things)).toEqual(
      board("led")
    )
  })
})

describe("what a turn is about", () => {
  const said = (text: string, more: object = {}) =>
    ({ kind: "user", id: text, at: 0, text, part: null, ...more }) as ThreadItem
  const did = (detail: string) =>
    ({
      kind: "tool",
      id: detail,
      at: 0,
      name: "Run",
      detail,
      state: "done",
    }) as ThreadItem

  it("is what was asked for, until the agent does something that names another thing", () => {
    const before = [
      said("move J3", { board: "main" }),
      did("pcb/main.circuit.tsx"),
    ]
    // (what went before the last message is another turn's)
    expect(
      aboutTurn([...before, said("why does the firmware reboot?")], things)
    ).toEqual(firmware("talk-speaker"))
    expect(
      aboutTurn(
        [
          ...before,
          said("why does the firmware reboot?"),
          did("cat /app/kit/firmware.md"),
          did("pcb/main.circuit.tsx"),
          did("pio test"),
        ],
        things
      )
    ).toEqual(board("main"))
    expect(
      aboutTurn([said("make it taller"), did("model.py")], things)
    ).toBeNull()
    expect(
      aboutTurn(
        [said("make it taller"), did("firmware/talk-speaker/src/a.cpp")],
        things
      )
    ).toEqual(firmware("talk-speaker"))
    expect(aboutTurn([], things)).toBeNull()
  })
})
