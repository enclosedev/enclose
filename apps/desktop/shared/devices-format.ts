// The boards plugged into this computer, as the project map has them: each a USB serial
// port (see electron/devices.ts, which watches them), with what it says it runs where it
// was asked and answered, and which of a map's firmware it is the board of.
//
// A board says what it runs to "enclose?" on its serial port, where its firmware is
// built on Enclose's own library (kit/firmware-lib: start.h), and in the first line of
// its log as it starts. One that does not is known by its USB serial number, where it
// has one of its own and the app's script wrote to it before (build/flashed.json); or by
// having been there, on the same port, ever since the script wrote to it.
import type { MapFirmware, ProjectMap } from "./map-format"

/** A USB serial port, as the computer lists it. */
export type UsbPort = {
  /** where it is: /dev/cu.usbmodem1101, COM3 */
  port: string
  vid: number
  pid: number
  serial: string | null
  /** what it calls itself: "CP2102 USB to UART Bridge Controller" */
  product: string | null
}

/** What a board says it runs. */
export type Running = {
  name: string
  version: string
  /** the revision of the board it was built for; null where it was built for none */
  revision: string | null
  source: string | null
}

/**
 * Whether a board was asked what it runs: it is not to be (one that was plugged in
 * before, and that the app never wrote to: it could be anything), it is to be once no
 * agent is at work (which may be writing to it), it is being, or it has been.
 */
export type Asked = "no" | "waiting" | "asking" | "done"

/**
 * A board plugged in: its port, what it said it runs, where it did, and since when it
 * has been seen there (ms), without having been pulled out.
 */
export type PluggedBoard = UsbPort & {
  running: Running | null
  asked: Asked
  since: number
  /** it said it has nothing on it: a new board, never written to */
  blank: boolean
  /** what its chip is, where it was read off it (see `chipOfProbe`); null where not */
  chip: Chip | null
  /** its port could not be opened, for want of permission (Linux: the dialout group) */
  denied: boolean
}

/**
 * What a chip is, as far as telling one board from another by it goes: which of its
 * maker's it is ("esp32s3"), and how much flash and PSRAM it has, in megabytes. Null
 * for what is not known of it: flash that is not in the part's name, PSRAM that is not
 * in the chip itself.
 */
export type Chip = {
  family: string
  flash: number | null
  psram: number | null
}

/**
 * The chip a board's design names, by its part number, where it is one of Espressif's:
 * a module ("ESP32-S3-MINI-1-N4R2": 4 MB of flash, 2 MB of PSRAM) or the chip on its own
 * ("ESP32-S3FN8": 8 MB of flash in its package, no PSRAM). Null of any other part.
 */
export function chipOfPart(part: unknown): Chip | null {
  if (typeof part !== "string") return null
  const name = part.trim().toUpperCase()
  const made = /^ESP32(?:-(S2|S3|C2|C3|C5|C6|C61|H2|P4))?(?=$|[-FR])/.exec(name)
  if (!made) return null
  const family = `esp32${(made[1] ?? "").toLowerCase()}`
  const rest = name.slice(made[0].length)
  // a module: what it has is at the end of its name (N4, N16R8, H4, N32R8V)
  const module = /-[NH](\d+)(?:R(\d+)V?)?$/.exec(rest)
  if (module)
    return {
      family,
      flash: Number(module[1]),
      psram: Number(module[2] ?? 0),
    }
  // the chip on its own: flash and PSRAM in its package, where it has them (FN8, FH4R2,
  // R8: one with no flash in it has its flash beside it, of a size its name does not say)
  const bare = /^(?:F[NH](\d+))?(?:R(\d+)V?)?$/.exec(rest)
  if (bare && made[1])
    return {
      family,
      flash: bare[1] ? Number(bare[1]) : null,
      psram: Number(bare[2] ?? 0),
    }
  return { family, flash: null, psram: null }
}

/**
 * The chip a firmware's board is designed with, by its part number, as far as telling a
 * board plugged in by it goes: one of Espressif's as `chipOfPart` reads it, or any other
 * (an ATtiny1614, an RP2040) as a chip of its own kind, which no ESP32 read off a board
 * is. Null where the design names no part.
 */
export function chipOfDesign(part: unknown): Chip | null {
  if (typeof part !== "string" || part.trim() === "") return null
  return (
    chipOfPart(part) ?? {
      family: part.trim().toLowerCase(),
      flash: null,
      psram: null,
    }
  )
}

/**
 * The chip on a board, in what Espressif's own tool says of it when it is asked for the
 * flash (esptool flash-id): which it is, the flash it finds, and the PSRAM in the chip.
 * Null where it said nothing of a chip.
 */
export function chipOfProbe(said: unknown): Chip | null {
  if (typeof said !== "string") return null
  const type = /^Chip type:\s+(ESP32(?:-[A-Z0-9]+)?)/im.exec(said)
  if (!type) return null
  const flash = /^Detected flash size:\s+(\d+)MB/im.exec(said)
  // (what the chip has in it is in a line of its own: none of it said, none known)
  const features = /^Features:\s+(.*)$/im.exec(said)
  const psram = features && /Embedded PSRAM (\d+)MB/i.exec(features[1])
  return {
    family: type[1].toLowerCase().replace("-", ""),
    flash: flash ? Number(flash[1]) : null,
    psram: features ? Number(psram?.[1] ?? 0) : null,
  }
}

/**
 * Whether the chip found on a board is the one a design names: of the same kind, with
 * the same flash, and (an ESP32-S3, whose PSRAM is in the chip) the same PSRAM. Null
 * where one of the two is not known, and there is no telling.
 */
export function chipFits(
  design: Chip | null,
  found: Chip | null
): boolean | null {
  if (!design || !found) return null
  if (design.family !== found.family) return false
  if (
    design.flash !== null &&
    found.flash !== null &&
    design.flash !== found.flash
  )
    return false
  if (
    design.family === "esp32s3" &&
    design.psram !== null &&
    found.psram !== null &&
    design.psram !== found.psram
  )
    return false
  return true
}

/**
 * A chip, as a card says it: which ("ESP32-S3"), and the memory it has, where that is
 * known ("4 MB, 2 MB PSRAM": its flash, and its PSRAM where it has some).
 */
export function chipSaid(chip: Chip): { name: string; has: string | null } {
  const name = chip.family.replace(/^esp32(.*)$/, (_, rest: string) =>
    rest ? `ESP32-${rest.toUpperCase()}` : "ESP32"
  )
  const has = [
    chip.flash !== null ? `${chip.flash} MB` : null,
    chip.psram ? `${chip.psram} MB PSRAM` : null,
  ].filter((one) => one !== null)
  return { name, has: has.length > 0 ? has.join(", ") : null }
}

/**
 * The part that is a firmware's chip, among the parts of its board: the one it names
 * (U1), or where it names none that is there, the only chip to write firmware to that
 * the board has. Null where there is no telling.
 */
export function partOfChip(
  parts: Readonly<Record<string, string>>,
  chip: string | null
): string | null {
  if (chip !== null && parts[chip]) return parts[chip]
  const chips = Object.values(parts).filter((one) => chipOfPart(one) !== null)
  return chips.length === 1 ? chips[0] : null
}

/** What a board is asked, on its serial port, and how its answer begins. */
export const ASKS = "enclose?"

/**
 * Whether what was heard of a board is a chip with nothing on it: an Espressif one says
 * so over and over as it starts, finds no program, and starts again ("invalid header:
 * 0xffffffff"), which also takes it off USB for a moment every few seconds.
 */
export const saidBlank = (heard: unknown) =>
  typeof heard === "string" && /invalid header: 0xffffffff/i.test(heard)

/**
 * What a board said it runs, in what was heard of it: its answer ("enclose! talk-speaker
 * 1.2.1-dev+3f2a9c1b A 3f2a9c1b6d0e4a7f"), or the first line of its log as it started
 * ("[I] enclose: talk-speaker 1.2.1-dev+3f2a9c1b, board revision A, source 3f2a…").
 * Null where it said neither.
 */
export function readSaid(heard: unknown): Running | null {
  if (typeof heard !== "string") return null
  const said =
    /^enclose! (\S+) (\S+) (\S+) (\S+)\s*$/m.exec(heard) ??
    /\] enclose: (\S+) (\S+), board revision (\S+), source (\S+)\s*$/m.exec(
      heard
    )
  if (!said) return null
  const [, name, version, revision, source] = said
  return {
    name,
    version,
    revision: revision === "?" ? null : revision,
    source: source === "unknown" ? null : source,
  }
}

/** The kind of thing on a port, by who made it and what: "303a:1001". */
export const usbKind = (port: { vid: number; pid: number }) =>
  `${port.vid.toString(16).padStart(4, "0")}:${port.pid.toString(16).padStart(4, "0")}`

/**
 * Whether a USB serial number is one to tell a board by. Many are not: the chip that
 * gives a board its port (a CP2102, a clone of an FTDI) often says the same of every
 * board, "0001" or all zeros.
 */
const tells = (serial: string) =>
  serial.length >= 8 && new Set(serial.replace(/[^0-9a-z]/gi, "")).size > 2

/**
 * What a board on USB is known by, where it can be told from another like it: what it
 * is and its serial number ("303a:1001:f412fa6f3c2c"). Null where it has none of its own.
 */
export function usbKey(port: {
  vid: number
  pid: number
  serial: string | null
}): string | null {
  const serial = port.serial?.trim() ?? ""
  return tells(serial) ? `${usbKind(port)}:${serial.toLowerCase()}` : null
}

/**
 * The same of a port as PlatformIO says it ("USB VID:PID=303A:1001 SER=F412FA6F3C2C
 * LOCATION=1-1"), which is how the app's script writes down what it wrote to: the kind
 * of thing it is, and what it is known by, where it can be.
 */
export function usbOfHwid(
  hwid: unknown
): { kind: string; key: string | null } | null {
  if (typeof hwid !== "string") return null
  const ids = /VID:PID=([0-9a-f]{4}):([0-9a-f]{4})/i.exec(hwid)
  if (!ids) return null
  const port = {
    vid: parseInt(ids[1], 16),
    pid: parseInt(ids[2], 16),
    serial: /\bSER=(\S+)/.exec(hwid)?.[1] ?? null,
  }
  return { kind: usbKind(port), key: usbKey(port) }
}

/**
 * What a board is ignored by in a project (see `MapProject.ignored`): its USB serial
 * number, where it has one that tells it from others; otherwise its kind, and every
 * board of that kind is ignored with it (a USB-serial adapter that has no serial).
 */
export const ignoreKey = (port: {
  vid: number
  pid: number
  serial: string | null
}): string => usbKey(port) ?? usbKind(port)

/** A board plugged in, as a card on the map says it. */
export type Seen = Pick<
  PluggedBoard,
  "port" | "vid" | "pid" | "serial" | "product" | "blank" | "chip" | "denied"
>

/**
 * How a firmware stands with the boards plugged in. Its board is: it says so itself
 * (`running`), or it is the board the app last wrote the firmware to. One is being asked.
 * There are boards plugged in that are no firmware's that is known: any could be its,
 * but those whose chip is not the one its board's design names. Or none is plugged in.
 */
export type Connection =
  | {
      state: "connected"
      board: Seen
      /** what it runs, as it says; or what was last written to it, where it does not */
      version: string | null
      running: boolean
    }
  | { state: "checking"; boards: Seen[]; fits: boolean }
  | {
      state: "unknown"
      boards: Seen[]
      /** its chip was read, and is the one the design of the firmware's board names */
      fits: boolean
    }
  | {
      state: "none"
      /** plugged in, and not its board: one with another chip than its board's design */
      differs?: Seen[]
      /** plugged in, and said by the user to be none of its project's */
      ignored?: Seen[]
    }

/** The boards a firmware's card has to show for how it stands with them. */
export const seenBy = (connection: Connection): Seen[] =>
  connection.state === "connected"
    ? [connection.board]
    : connection.state === "none"
      ? []
      : connection.boards

/**
 * What a thing on USB is, in a few words, by who made its port and what: the chip
 * itself, where its USB is its own (an ESP32's), and otherwise the chip that gives the
 * board its port, which says nothing of what is behind it.
 */
export function usbName(port: {
  vid: number
  pid: number
  product: string | null
}): string {
  const kind = usbKind(port)
  const maker = kind.slice(0, 4)
  if (kind === "303a:1001") return "ESP32, its own USB"
  if (maker === "303a") return "Espressif board"
  if (kind === "10c4:ea60") return "CP210x USB serial"
  if (kind === "1a86:55d4") return "CH9102 USB serial"
  if (maker === "1a86") return "CH340 USB serial"
  if (maker === "0403") return "FTDI USB serial"
  if (maker === "2e8a") return "Raspberry Pi Pico"
  if (maker === "2341" || maker === "2a03") return "Arduino"
  if (maker === "239a") return "Adafruit board"
  return port.product ?? "USB serial device"
}

/** What a firmware of a map goes by among them all: its project's id, and its name. */
export const firmwareKey = (project: string, name: string) =>
  `${project}\n${name}`

const NONE: Connection = { state: "none" }

/**
 * Each firmware of a map, and how it stands with the boards plugged in (see
 * `Connection`), by `firmwareKey`. A board that says what it runs is that firmware's,
 * by its name; one that does not is the firmware's that was last written to it, where
 * that is known (see `usbKey`; or it has been on its port since). A board
 * running something that is not on the map is none of its business, and is left out.
 */
export function connections(
  map: ProjectMap,
  plugged: readonly PluggedBoard[]
): Map<string, Connection> {
  const all = map.projects.flatMap((project) =>
    project.firmware.map((firmware) => ({
      key: firmwareKey(project.id, firmware.name),
      firmware,
      ignored: new Set(project.ignored),
    }))
  )
  const found = new Map<string, Connection>()
  const loose: PluggedBoard[] = []
  const seen = ({
    port,
    vid,
    pid,
    serial,
    product,
    blank,
    chip,
    denied,
  }: Seen): Seen => ({ port, vid, pid, serial, product, blank, chip, denied })
  for (const board of plugged) {
    const usb = usbKey(board)
    // (written to this board: one known by the same on USB, or the one on this port,
    // which has not been pulled out since)
    const written = (firmware: MapFirmware) =>
      firmware.boards.findLast(
        (one) =>
          (usb !== null && one.usb === usb) ||
          (one.port === board.port && Date.parse(one.at) >= board.since)
      )
    if (board.running) {
      const { name, version } = board.running
      const named = all.filter((one) => one.firmware.name === name)
      // (two of the same name, in two projects: the one that was written to this board)
      const theirs = named.filter((one) => written(one.firmware))
      for (const one of theirs.length > 0 ? theirs : named)
        found.set(one.key, {
          state: "connected",
          board: seen(board),
          version,
          running: true,
        })
      continue
    }
    const last = all
      .flatMap((one) => {
        const record = written(one.firmware)
        return record ? [{ key: one.key, record }] : []
      })
      .sort((a, b) => a.record.at.localeCompare(b.record.at))
      .at(-1)
    if (last && !found.has(last.key))
      found.set(last.key, {
        state: "connected",
        board: seen(board),
        version: last.record.version,
        running: false,
      })
    else if (!last) loose.push(board)
  }
  // a board no firmware is known to be on could be any's: but, where its chip was read,
  // only theirs whose board is designed with that chip, if any is; and never theirs
  // whose board is designed with another
  const could = new Map<string, { boards: PluggedBoard[]; fits: boolean }>()
  const differs = new Map<string, PluggedBoard[]>()
  const ignored = new Map<string, PluggedBoard[]>()
  for (const board of loose) {
    // (where the user said it is none of a project's, it is none of its firmware's)
    const key = ignoreKey(board)
    for (const one of all)
      if (one.ignored.has(key))
        ignored.set(one.key, [...(ignored.get(one.key) ?? []), board])
    const fit = all
      .filter((one) => !one.ignored.has(key))
      .map((one) => ({
        key: one.key,
        fits: chipFits(chipOfDesign(one.firmware.part), board.chip),
      }))
    const sure = fit.some((one) => one.fits === true)
    for (const one of fit) {
      if (one.fits === false) {
        differs.set(one.key, [...(differs.get(one.key) ?? []), board])
        continue
      }
      if (sure && one.fits !== true) continue
      const had = could.get(one.key) ?? { boards: [], fits: true }
      had.boards.push(board)
      had.fits &&= one.fits === true
      could.set(one.key, had)
    }
  }
  return new Map(
    all.map((one): [string, Connection] => {
      const connected = found.get(one.key)
      if (connected) return [one.key, connected]
      const open = could.get(one.key)
      if (!open) {
        const other = differs.get(one.key)
        const left = ignored.get(one.key)
        return [
          one.key,
          other || left
            ? {
                state: "none",
                ...(other && { differs: other.map(seen) }),
                ...(left && { ignored: left.map(seen) }),
              }
            : NONE,
        ]
      }
      return [
        one.key,
        {
          state: open.boards.some((board) => board.asked === "asking")
            ? "checking"
            : "unknown",
          boards: open.boards.map(seen),
          fits: open.fits,
        },
      ]
    })
  )
}
