// Builds, tests, flashes and releases a project's firmware, for Enclose (https://enclose.dev).
//
// This file belongs to Enclose: run it from where the app keeps it, from the top of the
// project, and do not copy it into a project. A project's firmware is in firmware/, one
// folder to each chip it programs, and each is a PlatformIO project with a few files of
// the app's beside it (firmware.json, flags.json, CHANGELOG.md):
//
//     node /path/to/kit/firmware.mjs <command> <name> [...]
//
//     init <name> --platform <p@x.y.z> --board <id> [--framework <f>]
//          [--pcb <file> --chip <U1> [--revision <A>]]
//                          a new firmware, its folders and files to begin with
//     import <folder> <name>
//                          an existing firmware, copied as it is into original/, to port
//     pins <name>          the pins the board gives the chip, as include/enclose/pins.h
//     build <name> [--env <e>]
//                          built, with its version stamped into it
//     test <name> [--env <e>]
//                          its tests, run on this computer (the native environment)
//     check <name> [--env <e>]
//                          held to the Enclose pattern, its format, and cppcheck
//     format <name>        its code formatted as Enclose formats it (clang-format)
//     latest <owner/name>  the latest version of a platform or library, to pin it to
//     devices              the boards plugged in, and where
//     flash <name> --port <p> [--release <x.y.z>] [--env <e>]
//                          built and written to the board on that port; or a release,
//                          as it was kept
//     monitor [<name>] --port <p> [--seconds 10] [--until <text>] [--reset] [--baud <b>]
//             [--send <line>]
//                          what the board says on its serial port, for so long
//     bench <name>         its tests for the board (bench/), and what is wrong with any
//     bench <name> run <id> --port <p>
//                          one of them run, as the Test card runs it
//     flag <name> add --title <t> --why <w> --severity <breaks|risky|nice> --board <b>
//                 [--firmware <f>] [--pin <p>] [--detail <d>]
//     flag <name> list | done <id> | decide <id> <board|firmware|leave> | remove <id>
//                          a change the board needs, said in a few words, for the user
//     release <name> <x.y.z> [--compatible A,B]
//                          a version made to keep: its files, hashes, SBOM, changelog
//                          and the code it was built from
//     discard <name>       its draft given up: the code as its last release has it
//     status <name>        how it stands
//
// It works with PlatformIO, of the version below, which it puts in a Python of its own
// the first time (in ~/.platformio/enclose/), from the python3 on the PATH. PlatformIO
// fetches each chip's tools itself, the first time they are wanted, into ~/.platformio:
// that is a while, and some hundreds of MB, once.
//
// What it finds out goes in the firmware's build/ folder, for the app to read, and what
// it did, a line at a time, in build/log.jsonl. The whole of what PlatformIO said is in
// build/<command>.log; what is printed is short, to be read.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The clang-format code is formatted with, put beside PlatformIO: one version, for all. */
export const CLANG_FORMAT = "19.1.7";
/** Enclose's own library, written into every firmware's lib/enclose/ (kit/firmware-lib). */
const LIBRARY = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "firmware-lib",
  "enclose",
);

/** The version of Enclose's library this app has: what a build writes into a firmware. */
export const LIBRARY_VERSION =
  JSON.parse(fs.readFileSync(path.join(LIBRARY, "library.json"), "utf8"))
    .version ?? "0.0.0";

/**
 * What each version of Enclose's library brought, in a few words: what the user is told
 * of a firmware on one before it, to decide whether to move it on.
 */
export const LIBRARY_NEWS = {
  "1.3.0":
    'secrets (a Wi-Fi password, a key) the app sends the board, read with enclose::secret("NAME")',
};

/** What the library brought after `from`, up to this app's, in a few words: "" for none. */
export function libraryNews(from, to = LIBRARY_VERSION) {
  return Object.keys(LIBRARY_NEWS)
    .filter(
      (version) =>
        (from === null || compareVersions(version, from) > 0) &&
        compareVersions(version, to) <= 0,
    )
    .sort(compareVersions)
    .map((version) => `${version}: ${LIBRARY_NEWS[version]}`)
    .join("; ");
}

/** The version of Enclose's library a firmware's code (or a release's) is on: null where none. */
const libraryOf = (dir) =>
  readJson(path.join(dir, "lib", "enclose", "library.json"))?.version ?? null;

/**
 * How a firmware stands with this app's Enclose library, in a line: null where its code,
 * and the board last written with it, are on it. `flashed` is that board's flash, as
 * build/flashed.json has it.
 */
export function libraryLine(code, flashed, name) {
  const behind = (version) =>
    version === null || compareVersions(version, LIBRARY_VERSION) < 0;
  const board = flashed ? (flashed.library ?? null) : undefined;
  const codeBehind = behind(code);
  const boardBehind = board !== undefined && behind(board);
  if (!codeBehind && !boardBehind) return null;
  const oldest =
    codeBehind && boardBehind && code && board
      ? compareVersions(code, board) < 0
        ? code
        : board
      : codeBehind
        ? code
        : board;
  return [
    `Enclose's library: ${code ?? "none"} in its code`,
    board !== undefined
      ? `, ${board ?? "one before 1.3.0"} on the board last written (${flashed.port})`
      : "",
    `; this app has ${LIBRARY_VERSION}, which brings ${libraryNews(oldest) || "fixes"}.`,
    ` Ask the user whether to move ${name} on to it, in a question of its own, saying in a few words what it brings them: never move the board on unasked. A build moves its code on; a flash, once they say yes, the board.`,
  ].join("");
}

/** The PlatformIO this works with: the one the app is known to work with. */
export const PLATFORMIO = "6.2.0";
/** The platform the tests are run on, on this computer. */
export const NATIVE = "native@1.2.1";
/** Where a project's firmware is, at its top. */
export const FOLDER = "firmware";
/** What a firmware's folder may be called. */
export const NAME = /^[a-z0-9][a-z0-9-]*$/;
/** How bad a change the board needs is: it will not work, it may not, it would be better. */
export const SEVERITIES = ["breaks", "risky", "nice"];
/** What the user may decide of one: change the board, get round it in firmware, leave it. */
export const DECISIONS = ["board", "firmware", "leave"];
/** How short what is said of a flag is kept: it is read in a glance, or not at all. */
export const LIMITS = { titleWords: 6, title: 48, why: 100, fix: 40 };
/**
 * How long a flag's detail may be: what the user reads when they come back to it, days
 * on, and ask what it was about. A few sentences, not a report.
 */
export const DETAIL = 600;

/**
 * A firmware's tests for the board, in bench/: what the Test card beside a board plugged
 * in lists, for the user to run with a press (the app reads them as
 * apps/desktop/shared/bench-format.ts does).
 */
export const BENCH = {
  folder: "bench",
  file: /^([a-z0-9][a-z0-9-]{0,39})\.json$/,
  most: 24,
  // (the app shows a name of 40 cut short; the card's list has room for 24 whole)
  name: 24,
  about: 200,
  seconds: 600,
  board: 10,
  script: 60,
};

/** What is wrong with a test's file, as the app would read it: nothing where it is right. */
export function benchProblems(id, test) {
  const problems = [];
  if (id === "watch")
    problems.push(
      "watch is the app's own (what the board says): call it something else.",
    );
  if (!test || typeof test !== "object" || Array.isArray(test))
    return [...problems, "It is to be a JSON object."];
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const list = (value) =>
    Array.isArray(value) && value.every((one) => typeof one === "string");
  if (!text(test.name)) problems.push("It has no name.");
  else if (text(test.name).length > BENCH.name)
    problems.push(
      `The name is ${BENCH.name} characters at most: two or three words, as "Play the tone".`,
    );
  if (!text(test.about)) problems.push("It does not say what it does: about.");
  else if (text(test.about).length > BENCH.about)
    problems.push(`What it does (about) is ${BENCH.about} characters at most.`);
  if (test.send !== undefined && !list(test.send))
    problems.push("send is a list of lines to write to the board.");
  if (test.run !== undefined && (!list(test.run) || test.run.length === 0))
    problems.push("run is the command and its words, as a list.");
  // (what a test runs is kept in bench/, where the user is asked again when it changes)
  if (
    list(test.run) &&
    test.run.some((word) => word.split(/[\\/]/).includes(".."))
  )
    problems.push(
      "A word of run goes outside bench/ (..): keep what a test runs in bench/.",
    );
  if (test.run !== undefined && test.send !== undefined)
    problems.push(
      "It both sends to the board and runs a script: one or the other.",
    );
  if (
    test.run === undefined &&
    !(list(test.send) && test.send.length > 0) &&
    !text(test.until)
  )
    problems.push(
      "It neither sends the board anything (send) nor waits for it to say something (until).",
    );
  if (
    test.seconds !== undefined &&
    !(
      typeof test.seconds === "number" &&
      test.seconds > 0 &&
      test.seconds <= BENCH.seconds
    )
  )
    problems.push(`seconds is a number from 1 to ${BENCH.seconds}.`);
  if (test.watch !== undefined && typeof test.watch !== "boolean")
    problems.push("watch is true or false.");
  return problems;
}

/** A firmware's tests, as its bench/ has them: each with what is wrong with it. */
export function benchOf(dir) {
  let names;
  try {
    names = fs.readdirSync(path.join(dir, BENCH.folder));
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const id = BENCH.file.exec(name)?.[1] ?? null;
      let test = null;
      let problems = [];
      try {
        test = JSON.parse(
          fs.readFileSync(path.join(dir, BENCH.folder, name), "utf8"),
        );
      } catch {
        problems = ["Its file is not JSON that reads."];
      }
      if (!id)
        problems.unshift(
          "Its file's name is lower case letters, figures and hyphens, .json: the app leaves it out.",
        );
      if (test) problems.push(...benchProblems(id ?? name, test));
      return { file: name, id, test, problems };
    });
}
/** Of what a build prints, so many errors are kept. */
const MOST_ERRORS = 20;
/** What is never copied in from a firmware brought in: made again, or not the firmware's. */
const NOT_COPIED = new Set([
  ".git",
  ".pio",
  ".vscode",
  "build",
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".DS_Store",
  "managed_components",
]);
/** The biggest file copied in, of a firmware brought in. */
const MOST_COPIED = 5 * 1024 * 1024;

// ---------------------------------------------------------------------------------------
// Versions

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

/** Whether a version is one by Semantic Versioning: 1.4.0, 2.0.0-rc.1. */
export const isVersion = (text) => SEMVER.test(String(text));

/** Which comes first of two versions, by Semantic Versioning: <0, 0 or >0. */
export function compareVersions(a, b) {
  const [, ...x] = SEMVER.exec(a) ?? [];
  const [, ...y] = SEMVER.exec(b) ?? [];
  for (let i = 0; i < 3; i++) {
    const d = Number(x[i] ?? 0) - Number(y[i] ?? 0);
    if (d !== 0) return d;
  }
  // a pre-release comes before the version it leads to
  if (!x[3] !== !y[3]) return x[3] ? -1 : 1;
  if (!x[3]) return 0;
  const p = x[3].split(".");
  const q = y[3].split(".");
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1;
    if (q[i] === undefined) return 1;
    const m = /^\d+$/.test(p[i]);
    const n = /^\d+$/.test(q[i]);
    if (m && n && Number(p[i]) !== Number(q[i]))
      return Number(p[i]) - Number(q[i]);
    if (m !== n) return m ? -1 : 1;
    if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

/**
 * What a build is called: the version released, where what it is built from is what was
 * released then; and otherwise on the way to the next, with what it was built from
 * (1.4.1-dev+3f2a9c1b), which comes after the release before it and before the next.
 */
export function buildVersion(version, hash, releases) {
  const same = releases.findLast((release) => release.sourceHash === hash);
  if (same) return same.version;
  return `${nextVersion(version)}-dev+${hash.slice(0, 8)}`;
}

/** The version after one, a patch on: what a draft is taken to be on the way to. */
export function nextVersion(version) {
  const [, major, minor, patch] = SEMVER.exec(version) ?? [, 0, 0, 0];
  return `${major}.${minor}.${Number(patch) + 1}`;
}

/**
 * The version a build is a draft of ("1.4.1", of 1.4.1-dev+3f2a9c1b): null where it is a
 * release's. A draft is the code as it is being worked on, since the last release.
 */
export function draftOf(version) {
  const found = /^(\d+\.\d+\.\d+)-dev\+[0-9a-f]+$/.exec(String(version));
  return found ? found[1] : null;
}

// ---------------------------------------------------------------------------------------
// platformio.ini

/**
 * An INI file as PlatformIO reads it: its sections, each its keys and values, a value
 * that goes on over lines indented under it as its lines.
 */
export function parseIni(text) {
  const sections = new Map();
  let section = null;
  let key = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (/^\s*[;#]/.test(raw) || raw.trim() === "") continue;
    const line = raw.replace(/\s+;.*$/, "");
    const head = /^\[([^\]]+)\]\s*$/.exec(line.trim());
    if (head && !/^\s/.test(raw)) {
      section = new Map();
      sections.set(head[1].trim(), section);
      key = null;
      continue;
    }
    if (!section) continue;
    if (/^\s/.test(raw) && key) {
      section.set(key, [...section.get(key), line.trim()]);
      continue;
    }
    const pair = /^([^=]+?)\s*=\s*(.*)$/.exec(line);
    if (!pair) continue;
    key = pair[1].trim();
    section.set(key, pair[2].trim() ? [pair[2].trim()] : []);
  }
  return sections;
}

/** The environments an INI has, by name: [env:device] is "device". */
export const envsOf = (ini) =>
  [...ini.keys()]
    .filter((name) => name.startsWith("env:"))
    .map((name) => name.slice(4));

/** What an environment has for a key, its own or else from [env]: its lines. */
export function valueOf(ini, env, key) {
  return ini.get(`env:${env}`)?.get(key) ?? ini.get("env")?.get(key) ?? [];
}

/** A list in an INI's value: over lines, or with commas between. */
const listed = (lines) =>
  lines
    .flatMap((line) => line.split(/,(?![^[]*\])/))
    .map((one) => one.trim())
    .filter(Boolean);

/** Whether what a package is asked for by can only ever be one version of it. */
export function pinned(spec) {
  const text = spec.trim();
  // a folder of the project's own, or one this computer has
  if (/^(symlink|file):\/\//.test(text)) return true;
  // from git, or a download: only at a tag or a commit
  if (/^[a-z+]+:\/\//.test(text) || /\.git(#|$)/.test(text))
    return /#[\w.-]+$/.test(text);
  const at = /@\s*(.+)$/.exec(text);
  if (!at) return false;
  return /^=?\s*\d+\.\d+(\.\d+)?([-+][\w.-]+)?$/.test(at[1].trim());
}

/**
 * What in a platformio.ini is not pinned to one version, that a build next month could
 * be built with something else: each with where it is.
 */
export function unpinnedIn(ini) {
  const found = [];
  for (const [name, section] of ini) {
    if (name !== "env" && !name.startsWith("env:")) continue;
    for (const key of ["platform", "platform_packages", "lib_deps"])
      for (const spec of listed(section.get(key) ?? []))
        if (!pinned(spec)) found.push({ section: name, key, spec });
  }
  return found;
}

// ---------------------------------------------------------------------------------------
// What PlatformIO said

/** Strip the colours a terminal would have. */
const plain = (text) => String(text).replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");

/** The errors a compiler or linker said, where, and how many warnings. */
export function diagnosticsOf(output) {
  const errors = [];
  let warnings = 0;
  const seen = new Set();
  for (const line of plain(output).split("\n")) {
    const at =
      /^(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning):\s*(.+)$/.exec(
        line.trim(),
      );
    if (at) {
      if (at[4] === "warning") {
        warnings++;
        continue;
      }
      const key = `${at[1]}:${at[2]}:${at[5]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      errors.push({
        file: at[1],
        line: Number(at[2]),
        column: at[3] ? Number(at[3]) : null,
        message: at[5].trim(),
      });
      continue;
    }
    // the linker's, which say no line
    const linked =
      /(undefined reference to .+|region .+ overflowed by \d+ bytes|multiple definition of .+)$/.exec(
        line,
      );
    if (linked && !seen.has(linked[1])) {
      seen.add(linked[1]);
      errors.push({ file: null, line: null, column: null, message: linked[1] });
    }
  }
  return {
    errors: errors.slice(0, MOST_ERRORS),
    more: Math.max(0, errors.length - MOST_ERRORS),
    warnings,
  };
}

/** How much of the chip's RAM and flash a build takes, as PlatformIO says it: bytes. */
export function sizesOf(output) {
  const of = (name) => {
    const at = new RegExp(
      `^${name}:.*\\(used (\\d+) bytes from (\\d+) bytes\\)`,
      "m",
    ).exec(plain(output));
    return at ? { used: Number(at[1]), total: Number(at[2]) } : null;
  };
  return { ram: of("RAM"), flash: of("Flash") };
}

/**
 * The platform, packages and libraries a build was made with, at their versions, from
 * what `pio pkg list` says of an environment.
 */
export function packagesOf(output) {
  let platform = null;
  const packages = [];
  const libraries = [];
  let inLibraries = false;
  for (const raw of plain(output).split("\n")) {
    const line = raw.trim();
    if (/^Libraries\b/.test(line)) {
      inLibraries = true;
      continue;
    }
    const head = /^Platform\s+(\S+)\s+@\s+(\S+)/.exec(line);
    if (head) {
      platform = { name: head[1], version: head[2] };
      inLibraries = false;
      continue;
    }
    const one = /^[│├└─\s|`-]*([\w.@/-]+)\s+@\s+([\w.+-]+)/.exec(line);
    if (one)
      (inLibraries ? libraries : packages).push({
        name: one[1],
        version: one[2],
      });
  }
  return { platform, packages, libraries };
}

/** What a test report of PlatformIO's comes to: each case, and how many passed. */
export function testsOf(report) {
  const cases = [];
  for (const suite of report?.test_suites ?? [])
    for (const one of suite.test_cases ?? []) {
      // (the suite's own line, where the program ended badly)
      if (one.name === `${suite.env_name}:${suite.test_name}` && !one.source) {
        if (one.status !== "PASSED")
          cases.push({
            suite: suite.test_name,
            name: "(the test program)",
            status: one.status,
            message: one.exception ?? one.message ?? null,
            file: null,
            line: null,
          });
        continue;
      }
      cases.push({
        suite: suite.test_name,
        name: one.name,
        status: one.status,
        message: one.message ?? one.exception ?? null,
        file: one.source?.file ?? null,
        line: one.source?.line ?? null,
      });
    }
  const count = (status) => cases.filter((one) => one.status === status).length;
  return {
    passed: count("PASSED"),
    failed: count("FAILED"),
    errored: count("ERRORED"),
    skipped: count("SKIPPED"),
    cases,
  };
}

/** The defects cppcheck found, as `pio check --json-output` gives them. */
export function defectsOf(output) {
  let said;
  try {
    const text = plain(output);
    said = JSON.parse(text.slice(text.indexOf("[")));
  } catch {
    return null;
  }
  const defects = [];
  for (const env of Array.isArray(said) ? said : [])
    for (const one of env.defects ?? [])
      defects.push({
        severity: String(one.severity ?? "low").toLowerCase(),
        message: String(one.message ?? ""),
        file: one.file ?? null,
        line: one.line ?? null,
        id: one.id ?? null,
      });
  return defects;
}

// ---------------------------------------------------------------------------------------
// A firmware brought in

/**
 * What kind of firmware a folder holds, by the files that say so: PlatformIO, an Arduino
 * sketch, ESP-IDF, Zephyr, the Pico SDK, STM32Cube, a Makefile, or none of these.
 */
export function kindOf(dir) {
  const has = (name) => fs.existsSync(path.join(dir, name));
  const read = (name) => {
    try {
      return fs.readFileSync(path.join(dir, name), "utf8");
    } catch {
      return "";
    }
  };
  const names = (() => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  })();
  if (has("platformio.ini")) return "platformio";
  const cmake = read("CMakeLists.txt");
  if (/find_package\s*\(\s*Zephyr/i.test(cmake) || has("prj.conf"))
    return "zephyr";
  if (/pico_sdk_import|pico_sdk_init/.test(cmake)) return "pico-sdk";
  if (
    /IDF_PATH|idf_component_register|project\.cmake/.test(cmake) ||
    has("sdkconfig")
  )
    return "esp-idf";
  if (names.some((name) => name.endsWith(".ino"))) return "arduino";
  if (names.some((name) => name.endsWith(".ioc"))) return "stm32cube";
  if (cmake) return "cmake";
  if (has("Makefile") || has("makefile")) return "make";
  return "unknown";
}

/** What a link leads to: null where it leads nowhere, or round to itself. */
function linked(file) {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

/**
 * Copy a firmware's folder as it is, but for what is made again or not its own. A link is
 * copied as what it links to: sketches often share their headers so (backend.h, a link to
 * ../shared/backend.h), and the firmware does not build without them. A folder is copied
 * once, however many links lead to it, and none that a link leads up to, that the
 * firmware is in itself. What is too big, or a link to nothing, is left out, and said.
 */
export function copyIn(
  from,
  to,
  skipped = [],
  seen = new Set(),
  top = fs.realpathSync(from),
) {
  const real = fs.realpathSync(from);
  if (seen.has(real)) return skipped;
  seen.add(real);
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (NOT_COPIED.has(entry.name) || entry.name.startsWith(".env")) continue;
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    const what = entry.isSymbolicLink() ? linked(source) : entry;
    if (!what) skipped.push(source);
    else if (what.isDirectory()) {
      const into = fs.realpathSync(source);
      if (top === into || top.startsWith(into + path.sep)) skipped.push(source);
      else copyIn(source, target, skipped, seen, top);
    } else if (what.isFile()) {
      if (fs.statSync(source).size > MOST_COPIED) skipped.push(source);
      else fs.copyFileSync(source, target);
    }
  }
  return skipped;
}

// ---------------------------------------------------------------------------------------
// The pins the board gives the chip

/** How a family of chips names its pins in code, by the PlatformIO platform it is built on. */
function styleOf(platform) {
  const name = String(platform ?? "")
    .replace(/@.*$/, "")
    .split("/")
    .pop();
  if (/^(espressif32|espressif8266|raspberrypi|rp2040)$/.test(name))
    return "number";
  if (/^atmelmegaavr$/.test(name)) return "megaavr";
  if (/^nordicnrf5[23]$/.test(name)) return "nrf";
  return "name";
}

/**
 * The pin of a chip a port is, as code names it, from what the board calls the port and
 * the names it is also known by ("PA1", "GPIO12", "IO12", "GP4", "P0_13"): null of a
 * port that is no pin to be driven or read (power, ground).
 */
export function pinOf(names, style) {
  for (const name of names) {
    const number = /^(?:GPIO|IO|GP)(\d+)$/i.exec(name);
    if (number) return { name, code: style === "number" ? number[1] : name };
    const port = /^P([A-K])(\d{1,2})$/.exec(name);
    if (port) return { name, code: style === "megaavr" ? `PIN_${name}` : name };
    const nrf = /^P(\d)[._](\d{1,2})$/.exec(name);
    if (nrf)
      return {
        name,
        code: style === "nrf" ? `NRF_GPIO_PIN_MAP(${nrf[1]}, ${nrf[2]})` : name,
      };
  }
  return null;
}

/** The pins of ESP32s that decide how they start, by which one: GPIO numbers. */
const STRAPPING = [
  [/ESP32-?C3/i, [2, 8, 9]],
  [/ESP32-?C6/i, [8, 9, 15]],
  [/ESP32-?S2/i, [0, 45, 46]],
  [/ESP32-?S3/i, [0, 3, 45, 46]],
  [/ESP32/i, [0, 2, 5, 12, 15]],
];

/** What a port's other names say it is besides a pin, that code driving it should mind. */
const SPECIAL =
  /^(N?_?RESET|NRST|RST|UPDI|SWDIO|SWCLK|SWO|JTAG\w*|TDI|TDO|TCK|TMS|BOOT\d?|EN|CHIP_PU|XTAL\w*|TOSC\d|OSC\w*|XIN|XOUT|USB_?D[PM+-]?|D[PM]|VBUS|ADC2\w*|AREF)$/i;

/** What a name is made into for C: upper case, and nothing but letters, figures and _. */
const cName = (text) =>
  String(text)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "_$1");

/**
 * The pins a board gives a chip on it (by its name there, "U1"), from the board as
 * tscircuit built it (pcb/build/<board>.circuit.json): each pin that is wired, named for
 * the net it is on where the net is named (BUTTON), and otherwise for what it goes to
 * (SW1_PIN1); with where it goes, and what is to be minded of it.
 */
export function pinMap(circuit, chip, platform) {
  const all = Array.isArray(circuit) ? circuit : [];
  const components = new Map(
    all
      .filter((one) => one.type === "source_component")
      .map((one) => [one.source_component_id, one]),
  );
  const part = [...components.values()].find((one) => one.name === chip);
  if (!part) return null;
  const ports = all.filter((one) => one.type === "source_port");
  const nets = new Map();
  for (const net of all.filter((one) => one.type === "source_net"))
    if (net.subcircuit_connectivity_map_key)
      nets.set(net.subcircuit_connectivity_map_key, net);
  const onNet = new Map();
  for (const port of ports) {
    const key = port.subcircuit_connectivity_map_key;
    if (!key) continue;
    if (!onNet.has(key)) onNet.set(key, []);
    onNet.get(key).push(port);
  }
  const style = styleOf(platform);
  const mpn = String(part.manufacturer_part_number ?? "");
  const strapping = STRAPPING.find(([pattern]) => pattern.test(mpn))?.[1] ?? [];
  const pins = [];
  const unwired = [];
  const taken = new Set();
  for (const port of ports.filter(
    (one) => one.source_component_id === part.source_component_id,
  )) {
    const names = [...new Set([port.name, ...(port.port_hints ?? [])])].filter(
      (name) => !/^(pin)?\d+$/.test(name),
    );
    const pin = pinOf(names, style);
    const key = port.subcircuit_connectivity_map_key;
    const net = key ? nets.get(key) : undefined;
    if (net?.is_ground || net?.is_power) continue;
    if (!pin) continue;
    const others = key
      ? (onNet.get(key) ?? [])
          .filter((one) => one.source_component_id !== part.source_component_id)
          .map(
            (one) =>
              `${components.get(one.source_component_id)?.name}.${one.name}`,
          )
          .filter((one) => !/_internal_\d+$/.test(one))
      : [];
    if (!net && others.length === 0) {
      unwired.push(pin.name);
      continue;
    }
    let signal = cName(net?.name ?? others[0].replace(".", "_"));
    while (taken.has(signal)) signal += "_";
    taken.add(signal);
    const notes = [];
    for (const name of names)
      if (SPECIAL.test(name) && name !== pin.name) notes.push(`also ${name}`);
    const number = /^(?:GPIO|IO|GP)(\d+)$/i.exec(pin.name);
    if (number && strapping.includes(Number(number[1])))
      notes.push(
        "a strapping pin: how it is pulled at power-up decides how the chip starts",
      );
    pins.push({
      signal,
      pin: pin.name,
      code: pin.code,
      number: port.pin_number ?? null,
      net: net?.name ?? null,
      to: others,
      notes,
    });
  }
  pins.sort((a, b) => a.signal.localeCompare(b.signal));
  return { chip, part: mpn || null, style, pins, unwired };
}

/** The header the pins are given to the code in, from a pin map: never edited by hand. */
export function pinsHeader(map, board) {
  const width = Math.max(
    0,
    ...map.pins.map((one) => `PIN_${one.signal}`.length),
  );
  const lines = [
    `// The pins ${board} gives ${map.chip}${map.part ? ` (${map.part})` : ""}.`,
    "// Made by Enclose (kit/firmware.mjs pins) from the board as it was last built: do not",
    "// edit. Name a net on the board for what it does (net.BUTTON) and it is named so here.",
    "#pragma once",
    "",
    ...map.pins.map((one) => {
      const to = [one.net ? `net ${one.net}` : null, ...one.to].filter(Boolean);
      const notes = one.notes.length ? `; ${one.notes.join("; ")}` : "";
      return `#define ${`PIN_${one.signal}`.padEnd(width)} ${one.code}  // pin ${one.number ?? "?"}, ${one.pin}: ${to.join(", ")}${notes}`;
    }),
    "",
  ];
  if (map.unwired.length)
    lines.push(`// Not wired: ${map.unwired.join(", ")}`, "");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------
// Flags: a change the board needs

/** What is wrong with what a flag says, for it to be read in a glance: nothing, where it is fine. */
export function flagProblems(flag) {
  const problems = [];
  const title = String(flag.title ?? "").trim();
  if (!title) problems.push("It needs a title.");
  else {
    if (title.split(/\s+/).length > LIMITS.titleWords)
      problems.push(`The title is ${LIMITS.titleWords} words at most.`);
    if (title.length > LIMITS.title)
      problems.push(`The title is ${LIMITS.title} characters at most.`);
  }
  const why = String(flag.why ?? "").trim();
  if (!why) problems.push("It needs a why: one line, what goes wrong.");
  else if (why.length > LIMITS.why)
    problems.push(`The why is one line, ${LIMITS.why} characters at most.`);
  if (!SEVERITIES.includes(flag.severity))
    problems.push(`Its severity is one of ${SEVERITIES.join(", ")}.`);
  const board = String(flag.board ?? "").trim();
  if (!board)
    problems.push("It needs the change on the board, in a few words.");
  else if (board.length > LIMITS.fix)
    problems.push(
      `The change on the board is ${LIMITS.fix} characters at most.`,
    );
  if (flag.firmware != null && String(flag.firmware).length > LIMITS.fix)
    problems.push(
      `The way round it in firmware is ${LIMITS.fix} characters at most.`,
    );
  if (flag.detail != null && String(flag.detail).trim().length > DETAIL)
    problems.push(
      `The detail is a few sentences, ${DETAIL} characters at most.`,
    );
  return problems;
}

/** What a flag is called by, from its title: lower case, with dashes. */
export const slugOf = (text) =>
  String(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "") || "flag";

/** A flag as a card, as the user would have it: a few lines. */
export function cardOf(flag) {
  const mark = { breaks: "⚠", risky: "●", nice: "○" }[flag.severity] ?? "●";
  const said = { breaks: "Breaks", risky: "Risky", nice: "Nice to have" }[
    flag.severity
  ];
  const decided = flag.decision
    ? `  Decided: ${{ board: "change the board", firmware: "firmware fix", leave: "leave it" }[flag.decision]}${flag.done ? " (done)" : ""}`
    : "  Not decided yet";
  return [
    `${mark} ${flag.title}  [${said}]  (${flag.id})`,
    `  ${flag.why}`,
    `  Board: ${flag.board}    Firmware: ${flag.firmware ?? "no workaround"}`,
    decided,
  ].join("\n");
}

// ---------------------------------------------------------------------------------------
// Releases

/**
 * A changelog with what it has under Unreleased made the release's: a heading of its own
 * with the date, and Unreleased left empty above it. Null where Unreleased says nothing,
 * which a release cannot be made without.
 */
export function rolledChangelog(text, version, date) {
  const lines = String(text).split("\n");
  const at = lines.findIndex((line) =>
    /^##\s*\[?Unreleased\]?\s*$/i.test(line),
  );
  if (at < 0) return null;
  let end = lines.findIndex((line, i) => i > at && /^##\s/.test(line));
  if (end < 0) end = lines.length;
  const body = lines.slice(at + 1, end);
  if (!body.some((line) => /^\s*[-*]\s+\S/.test(line))) return null;
  return [
    ...lines.slice(0, at + 1),
    "",
    `## [${version}] - ${date}`,
    ...body,
    ...lines.slice(end),
  ].join("\n");
}

/** A software bill of materials for a release, as CycloneDX 1.5 has one (JSON). */
export function sbomOf({ name, version, at, packages, libraries, platform }) {
  const component = (kind, one) => ({
    type: kind,
    "bom-ref": `${one.name}@${one.version}`,
    name: one.name,
    version: one.version,
    ...(one.license ? { licenses: [{ expression: one.license }] } : {}),
  });
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    serialNumber: `urn:uuid:${uuidOf(`${name}@${version}@${at}`)}`,
    version: 1,
    metadata: {
      timestamp: at,
      tools: {
        components: [{ type: "application", name: "Enclose firmware kit" }],
      },
      component: {
        type: "firmware",
        "bom-ref": `${name}@${version}`,
        name,
        version,
      },
    },
    components: [
      ...(platform ? [component("platform", platform)] : []),
      ...packages.map((one) =>
        component(/^framework-/.test(one.name) ? "framework" : "library", one),
      ),
      ...libraries.map((one) => component("library", one)),
    ],
  };
}

/** A UUID (of version 4's shape) made from some text, so the same text gives the same. */
function uuidOf(text) {
  const hex = createHash("sha256").update(text).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ---------------------------------------------------------------------------------------
// The Enclose pattern: what every firmware's code is held to, whoever writes it
// (kit/firmware.md, "How the code is laid out")

/** The files of a firmware's own code the pattern is held to: not Enclose's, not tests. */
export const isOwnCode = (file) =>
  /\.(c|cc|cpp|h|hh|hpp|ino)$/.test(file) &&
  /^(src|include|lib)\//.test(file) &&
  !/^(lib|include)\/enclose\//.test(file);

/** What a file says with its comments and the insides of its strings blanked out, lines kept. */
export function codeOf(text) {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    const d = text[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && text[i] !== "\n") {
        out += " ";
        i++;
      }
    } else if (c === "/" && d === "*") {
      out += "  ";
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) {
        out += text[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < n) {
        out += "  ";
        i += 2;
      }
    } else if (c === '"' || c === "'") {
      out += c;
      i++;
      while (i < n && text[i] !== c && text[i] !== "\n") {
        if (text[i] === "\\" && i + 1 < n) {
          out += " ";
          i++;
        }
        out += " ";
        i++;
      }
      if (i < n && text[i] === c) {
        out += c;
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/**
 * What the pattern holds a line of code to: each rule, what it finds, and what is said of
 * it. A line may be let off one, with its reason, in a comment on it or the line above:
 * `// enclose: allow delay: the codec needs 5 ms to wake, once, in begin()`.
 */
export const RULES = [
  {
    rule: "delay",
    finds: /\bdelay\s*\(/,
    says: () =>
      "delay() stops everything else: keep time with enclose::Every or a State, and return",
  },
  {
    rule: "unbounded",
    finds: /\b(sprintf|vsprintf|strcpy|strcat|gets)\s*\(/,
    says: (found) =>
      `${found[1]}() can write past the end of its buffer: use snprintf (or strncpy, strncat) with its size`,
  },
  {
    rule: "pin-number",
    finds:
      /\b(pinMode|digitalWrite|digitalRead|analogRead|analogWrite|attachInterrupt|digitalPinToInterrupt|ledcAttachPin|ledcAttach|tone|noTone)\s*\(\s*\d/,
    says: () =>
      "a pin by its number: use its PIN_ name from enclose/pins.h, so that it moves with the board",
  },
  {
    rule: "busy-wait",
    finds: /\bwhile\s*\((?:[^()]|\([^()]*\))*\)\s*(;|\{\s*\})/,
    says: () =>
      "a loop that only waits: look once each tick instead, and go on when it is so",
  },
];

/** A secret's file, included: what a firmware's secrets were once kept in. */
const SECRET_FILE =
  /^\s*#\s*include\s*["<](?:[^">]*\/)?(secrets?\.h(?:pp)?)[">]/;
/** A secret's name, as the library takes it (kit/firmware-lib: secret.h). */
export const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,14}$/;

/** The secrets a text reads, by the names written out in it: enclose::secret("NAME"). */
export function secretsOf(text) {
  return [
    ...new Set(
      [...text.matchAll(/\benclose::secret\s*\(\s*"([^"\\\n]*)"\s*\)/g)].map(
        (found) => found[1],
      ),
    ),
  ].sort();
}

/** How long main.cpp may be, in lines of code: it makes the modules and runs them. */
export const MAIN_LINES = 60;

const ALLOW = /enclose:\s*allow\s+([a-z-]+)(?:\s*[:—–-]\s*(.*))?/;

/**
 * The chip's own debug log turned up in platformio.ini, which says what the Wi-Fi and the
 * network are sent (a password, a header) as it is, out of reach of the library's
 * [secret].
 */
const VERBOSE_LOG =
  /(?:\b|-D)(?:CORE_DEBUG_LEVEL\s*=\s*[45]\b|ARDUHAL_LOG_LEVEL_(?:DEBUG|VERBOSE)\b|LOG_LOCAL_LEVEL\s*=\s*ESP_LOG_(?:DEBUG|VERBOSE)\b|(?:CONFIG_)?LOG_DEFAULT_LEVEL_(?:DEBUG|VERBOSE)\b)/;

/**
 * Where a firmware's own code is not as the pattern has it: each problem's rule, file,
 * line and what to do; and the lines let off a rule, with why. `files` are the firmware's
 * own code (isOwnCode) with what each says; `tests` the folders in its test/; `ini` what
 * its platformio.ini says.
 */
export function patternProblems(files, tests, ini = "") {
  const problems = [];
  const allowed = [];
  if (files.some(({ text }) => secretsOf(text).length > 0)) {
    const lines = ini.split("\n");
    const at = lines.findIndex(
      (line) => !/^\s*[;#]/.test(line) && VERBOSE_LOG.test(line),
    );
    if (at >= 0)
      problems.push({
        rule: "secret-debug",
        file: "platformio.ini",
        line: at + 1,
        says: "the chip's own debug log is turned up, and it says what the Wi-Fi and the network are sent (a password, a header) as it is, past the library's [secret]: the firmware reads secrets, so keep it at warnings (CORE_DEBUG_LEVEL=2) or below",
      });
  }
  for (const { file, text } of files) {
    const name = path.posix.basename(file);
    if (!/^[a-z0-9_]+\.[a-z]+$/.test(name))
      problems.push({
        rule: "file-name",
        file,
        line: null,
        says: `call it in lower case, with underscores (${name.toLowerCase().replace(/[^a-z0-9_.]+/g, "_")})`,
      });
    const said = text.split("\n");
    const code = codeOf(text).split("\n");
    // (what is between quotes is not in `code`: a secret's file and name are read off
    // the line as it is written)
    said.forEach((line, at) => {
      const found = SECRET_FILE.exec(line);
      if (found && code[at]?.trim().startsWith("#"))
        problems.push({
          rule: "secret-in-code",
          file,
          line: at + 1,
          says: `${found[1]} is compiled into every build, and every copy of one: read each secret with enclose::secret("NAME") instead, which the app sends to the board (kit/firmware.md, Secrets), and take ${found[1]} away`,
        });
      // (how long one is may be said: strlen of it)
      const shown = line.replace(
        /\bstrlen\s*\(\s*enclose::secret\s*\([^)]*\)\s*\)/g,
        "",
      );
      if (
        /\benclose::secret\s*\(/.test(shown) &&
        /\b(Serial\d?\s*\.\s*(print|println|printf|write)|printf|puts|ENCLOSE_(ERROR|WARN|INFO|DEBUG)|ESP_LOG[EWIDV]|log_[ewidv])\s*\(/.test(
          shown,
        )
      )
        problems.push({
          rule: "secret-shown",
          file,
          line: at + 1,
          says: "a secret read straight into a print or the log: a secret's value is never shown; say only whether it is there, or how long it is",
        });
      for (const name of secretsOf(line))
        if (!SECRET_NAME.test(name))
          problems.push({
            rule: "secret-name",
            file,
            line: at + 1,
            says: `${JSON.stringify(name)} is not a secret's name: a capital letter, then capitals, digits and _, 15 at most (WIFI_PASSWORD)`,
          });
    });
    code.forEach((line, at) => {
      for (const { rule, finds, says } of RULES) {
        const found = finds.exec(line);
        if (!found) continue;
        // (a do { } while (...); is not a wait)
        if (rule === "busy-wait" && /\}\s*$/.test(line.slice(0, found.index)))
          continue;
        const off = [said[at], said[at - 1] ?? ""]
          .map((one) => ALLOW.exec(one))
          .find((one) => one && one[1] === rule);
        if (off?.[2]?.trim())
          allowed.push({ rule, file, line: at + 1, why: off[2].trim() });
        else
          problems.push({
            rule,
            file,
            line: at + 1,
            says: off
              ? `it is let off ${rule}, but not why: say why after the rule`
              : says(found),
          });
      }
    });
    if (/^src\/main\.(c|cc|cpp|ino)$/.test(file)) {
      const lines = code.filter((line) => line.trim()).length;
      if (lines > MAIN_LINES)
        problems.push({
          rule: "main",
          file,
          line: null,
          says: `${lines} lines of code: main only makes the modules and runs them (${MAIN_LINES} at most); move the rest into modules of their own, in src/`,
        });
    }
  }
  const logic = [
    ...new Set(
      files
        .map(({ file }) => /^lib\/([^/]+)\//.exec(file)?.[1])
        .filter(Boolean),
    ),
  ];
  for (const one of logic.sort())
    if (!tests.includes(`test_${one}`))
      problems.push({
        rule: "untested",
        file: `lib/${one}/`,
        line: null,
        says: `its logic has no tests: write them in test/test_${one}/`,
      });
  return { problems, allowed };
}

/** A firmware's own code, as patternProblems takes it, and the folders of its tests. */
function ownCode(dir) {
  const files = sourceFiles(dir)
    .filter(isOwnCode)
    .map((file) => ({ file, text: readText(path.join(dir, file)) }));
  let tests = [];
  try {
    tests = fs
      .readdirSync(path.join(dir, "test"), { withFileTypes: true })
      .filter((one) => one.isDirectory())
      .map((one) => one.name);
  } catch {
    // none
  }
  return { files, tests };
}

/** The problems, a line each. */
const sayProblems = (problems, most = 30) =>
  [
    ...problems
      .slice(0, most)
      .map(
        (one) =>
          `  [${one.rule}] ${one.file}${one.line ? `:${one.line}` : ""}: ${one.says}`,
      ),
    ...(problems.length > most ? [`  and ${problems.length - most} more`] : []),
  ].join("\n");

/** Enclose's code style, for clang-format: written into each firmware at every build. */
export const STYLE = `# Enclose's code style (kit/firmware.md). Written by kit/firmware.mjs: never edit it.
# Format the code with: node <kit>/firmware.mjs format <name>
BasedOnStyle: Google
IndentWidth: 2
ColumnLimit: 100
DerivePointerAlignment: false
PointerAlignment: Left
AllowShortFunctionsOnASingleLine: Inline
AllowShortIfStatementsOnASingleLine: WithoutElse
SortIncludes: Never
IncludeBlocks: Preserve
`;

/** Every file of a folder within it, relative to it, in order. */
function filesIn(dir) {
  const files = [];
  const walk = (at) => {
    for (const entry of fs.readdirSync(path.join(dir, at), {
      withFileTypes: true,
    })) {
      const relative = at ? `${at}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(relative);
      else if (entry.isFile()) files.push(relative);
    }
  };
  walk("");
  return files.sort();
}

/**
 * Write Enclose's own into a firmware, as this app has it: lib/enclose/ and the code
 * style. Only what differs is written, so a build of the same is the same.
 */
function writeOwn(dir) {
  const into = path.join(dir, "lib", "enclose");
  const ours = filesIn(LIBRARY);
  let theirs = [];
  try {
    theirs = filesIn(into);
  } catch {
    // none yet
  }
  for (const file of theirs)
    if (!ours.includes(file)) fs.rmSync(path.join(into, file));
  for (const file of ours) {
    const text = fs.readFileSync(path.join(LIBRARY, file), "utf8");
    if (readText(path.join(into, file)) !== text)
      writeWhole(path.join(into, file), text);
  }
  if (readText(path.join(dir, ".clang-format")) !== STYLE)
    writeWhole(path.join(dir, ".clang-format"), STYLE);
}

// ---------------------------------------------------------------------------------------
// A firmware's folder

/** The files a firmware is built from, within its folder: what its source hash is of. */
export function sourceFiles(
  dir,
  folders = ["src", "include", "lib", "boards"],
) {
  const files = [];
  const walk = (at) => {
    let entries;
    try {
      entries = fs.readdirSync(path.join(dir, at), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const relative = at ? `${at}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(relative);
      else if (entry.isFile()) files.push(relative);
    }
  };
  for (const folder of folders) walk(folder);
  if (folders.includes("src"))
    for (const file of [
      "platformio.ini",
      "partitions.csv",
      "sdkconfig.defaults",
    ])
      if (fs.existsSync(path.join(dir, file))) files.push(file);
  return files.sort();
}

/** A firmware's tests, within its folder. */
const testFiles = (dir) => sourceFiles(dir, ["test"]);

/** The user's own, out of the history: never kept with a release, nor put back by one. */
const SECRETS = "include/secrets.h";
/** Where a release keeps the code it was built from, in its folder. */
const KEPT = "source";
/** Where the last draft given up is kept, in build/, until the next is. */
const DISCARDED = "discarded";

/** The files a release keeps of its code, and a discard puts back: its source and tests. */
const keptFiles = (dir) =>
  [...sourceFiles(dir), ...testFiles(dir)].filter((file) => file !== SECRETS);

/** A file copied to where it is to be, its folders made on the way. */
function copyTo(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

/** The folders within one that have nothing in them, taken away, deepest first. */
function pruneEmpty(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries)
    if (entry.isDirectory()) {
      const at = path.join(dir, entry.name);
      pruneEmpty(at);
      if (fs.readdirSync(at).length === 0) fs.rmdirSync(at);
    }
}

/**
 * Give a firmware's draft up: its code put back as a release kept it (`kept`, that
 * release's source/), and the draft kept aside in build/discarded/ until the next one is
 * given up. The user's secrets are left as they are.
 */
export function discardDraft(dir, kept) {
  const aside = path.join(dir, "build", DISCARDED);
  fs.rmSync(aside, { recursive: true, force: true });
  const now = [...keptFiles(dir), "CHANGELOG.md"].filter((file) =>
    fs.existsSync(path.join(dir, file)),
  );
  for (const file of now) copyTo(path.join(dir, file), path.join(aside, file));
  for (const file of now) fs.rmSync(path.join(dir, file));
  for (const file of sourceFilesAll(kept))
    copyTo(path.join(kept, file), path.join(dir, file));
  for (const folder of ["src", "include", "lib", "boards", "test"])
    pruneEmpty(path.join(dir, folder));
}

/**
 * What a firmware is built from, as one hash: the same files, the same hash. With
 * `tests`, its tests too: what a run of them is of.
 */
export function sourceHash(dir, tests = false) {
  const hash = createHash("sha256");
  const files = sourceFiles(dir);
  if (tests) files.push(...testFiles(dir));
  for (const file of files) {
    hash.update(`${file}\0`);
    hash.update(fs.readFileSync(path.join(dir, file)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

/** A file's SHA-256. */
const sha256 = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** Read a JSON file, or `otherwise` where there is none, or it does not read. */
function readJson(file, otherwise = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return otherwise;
  }
}

/** A file written whole, or not at all: the app may read it the moment it is there. */
function writeWhole(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, text);
  fs.renameSync(`${file}.part`, file);
}
const writeJson = (file, value) =>
  writeWhole(file, `${JSON.stringify(value, null, 2)}\n`);

/** The releases a firmware has, oldest first: what each manifest says. */
export function releasesOf(dir) {
  const folder = path.join(dir, "releases");
  let names = [];
  try {
    names = fs.readdirSync(folder);
  } catch {
    return [];
  }
  return names
    .filter(isVersion)
    .map((name) => readJson(path.join(folder, name, "manifest.json")))
    .filter((one) => one && isVersion(one.version))
    .sort((a, b) => compareVersions(a.version, b.version));
}

// ---------------------------------------------------------------------------------------
// The command

/** The version of this file's own: what it writes, the app reads by. */
const FORMAT = 1;

const stop = (why) => {
  console.error(why);
  process.exit(1);
};

/** What is after a flag on the command line, or null; and whether a flag is there. */
function option(args, name) {
  const at = args.indexOf(`--${name}`);
  if (at < 0) return null;
  const value = args[at + 1];
  return value === undefined || value.startsWith("--") ? "" : value;
}
const has = (args, name) => args.includes(`--${name}`);
/** What is on the command line that is no flag nor the value of one. */
function positional(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      if (args[i + 1] !== undefined && !args[i + 1].startsWith("--")) i++;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}

/** A number on the command line, or what it is where none is given or it is no number. */
export function numberOf(text, otherwise) {
  const number = Number(text);
  return text != null && String(text).trim() !== "" && Number.isFinite(number)
    ? number
    : otherwise;
}

/**
 * A firmware's folder, from its name or where it is: always one of this project's, in
 * firmware/ where the script is run (the top of the project), never another's.
 */
function firmwareDir(given) {
  if (!given) stop(`Say which firmware: its name, in ${FOLDER}/.`);
  const dir =
    given.includes("/") || given.includes(path.sep)
      ? path.resolve(given)
      : path.resolve(FOLDER, given);
  const name = path.basename(dir);
  // (as the disk has them, where they are there: /tmp and /private/tmp are one)
  const real = (at) => {
    try {
      return fs.realpathSync(at);
    } catch {
      return at;
    }
  };
  if (
    real(path.dirname(dir)) !== real(path.join(process.cwd(), FOLDER)) ||
    !NAME.test(name)
  )
    stop(
      `A firmware is a folder in ${FOLDER}/ at the top of this project, called in lower case letters, figures and hyphens (${FOLDER}/main), and the script is run from the top of the project: ${given} is not one.`,
    );
  return { dir, name, root: path.dirname(path.dirname(dir)) };
}

/** A firmware's own settings, as firmware.json has them. */
function configOf(dir) {
  const said = readJson(path.join(dir, "firmware.json"));
  if (!said)
    stop(
      `${path.relative(process.cwd(), dir) || dir} has no firmware.json: make it with init, or bring one in with import.`,
    );
  const board = said.board ?? null;
  // (the board says which revision it is, where it does: firmware.json only where not)
  const revision =
    board && boardRevision(path.dirname(path.dirname(dir)), board.file);
  return {
    format: FORMAT,
    version: isVersion(said.version) ? said.version : "0.0.0",
    env: typeof said.env === "string" && said.env ? said.env : "device",
    board: board && revision ? { ...board, revision } : board,
    imported: said.imported ?? null,
  };
}

/** What a board revision may be written as: A, B, 2, 1.1. */
export const REVISION = /^[A-Za-z0-9][A-Za-z0-9.-]{0,7}$/;

/**
 * A board's revision, as its own small file in pcb/ says (main.board.json beside
 * main.circuit.tsx): null where it says none.
 */
export function boardRevision(root, file) {
  if (typeof file !== "string" || !file.endsWith(".circuit.tsx")) return null;
  const said = readJson(
    path.join(root, file.replace(/\.circuit\.tsx$/, ".board.json")),
  );
  return typeof said?.revision === "string" && REVISION.test(said.revision)
    ? said.revision
    : null;
}

/** Write down what was done, a line of it, for the app. */
function logged(dir, action, fields = {}) {
  const file = path.join(dir, "build", "log.jsonl");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(
    file,
    `${JSON.stringify({ at: new Date().toISOString(), action, ...fields })}\n`,
  );
}

/** Where the Python is that PlatformIO is put in. */
const venv = () =>
  process.env.ENCLOSE_PLATFORMIO_HOME ??
  path.join(os.homedir(), ".platformio", "enclose", `platformio-${PLATFORMIO}`);
const binOf = (dir, name) =>
  path.join(dir, process.platform === "win32" ? "Scripts" : "bin", name);

/** Run a command: what it said, together, and how it ended. */
function run(command, args, { cwd, env, log } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, PLATFORMIO_NO_ANSI: "true", ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const out = log ? fs.createWriteStream(log) : null;
    const take = (chunk) => {
      output += chunk;
      out?.write(chunk);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", (error) => {
      out?.end();
      resolve({ code: null, output: `${output}${error.message}` });
    });
    child.on("close", (code) => {
      out?.end();
      resolve({ code, output });
    });
  });
}

/** PlatformIO, put in a Python of its own the first time: where its command is. */
async function platformio() {
  const home = venv();
  const pio = binOf(home, "pio");
  const marker = path.join(home, "enclose.json");
  if (readJson(marker)?.platformio === PLATFORMIO && fs.existsSync(pio))
    return pio;
  console.log(
    `Putting PlatformIO ${PLATFORMIO} in a Python of its own, once: ${home}`,
  );
  fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(home), { recursive: true });
  // (what is half made is taken away: only enclose.json, written last, says it is there)
  const failed = (why) => {
    fs.rmSync(home, { recursive: true, force: true });
    stop(why);
  };
  const made = await run("python3", ["-m", "venv", home]);
  if (made.code !== 0) failed(venvFailed(made.output, made.code === null));
  const put = await run(binOf(home, "python"), [
    "-m",
    "pip",
    "install",
    "--quiet",
    "--disable-pip-version-check",
    `platformio==${PLATFORMIO}`,
  ]);
  if (put.code !== 0 || !fs.existsSync(pio))
    failed(
      `Could not put PlatformIO in: ${put.output.trim().split("\n").at(-1)}`,
    );
  writeJson(marker, { platformio: PLATFORMIO });
  return pio;
}

/**
 * Why a Python for PlatformIO could not be made, from what python3 -m venv said: on
 * Debian and Ubuntu, python3 comes without venv (no ensurepip), which is a package.
 */
export function venvFailed(output, missing = false) {
  const said = String(output).trim().split("\n").slice(-12).join("\n");
  if (missing)
    return `Could not make a Python for PlatformIO: there is no python3 on the PATH. Install Python 3, then run this again.${said ? `\n${said}` : ""}`;
  if (/ensurepip|python3-venv/i.test(String(output)))
    return `Could not make a Python for PlatformIO: this python3 has no venv. Install it with sudo apt install python3-venv (Debian, Ubuntu), then run this again. What it said:\n${said}`;
  return `Could not make a Python for PlatformIO. What python3 -m venv said:\n${said}`;
}

/** What to install for a C++ compiler, on this computer's system: the tests need one. */
export function compilerWanted(platform) {
  if (platform === "darwin")
    return "The tests are built on this computer, with a C++ compiler, and it has none: install Apple's command line tools (xcode-select --install), then run the tests again.";
  if (platform === "linux")
    return "The tests are built on this computer, with a C++ compiler (g++), and it has none: install build-essential (Debian, Ubuntu: sudo apt install build-essential), gcc-c++ (Fedora: sudo dnf install gcc-c++) or base-devel (Arch: sudo pacman -S base-devel), then run the tests again.";
  return "The tests are built on this computer, with a C++ compiler (g++), and it has none on the PATH: install one, then run the tests again.";
}

/** Whether this computer has a C++ compiler that runs: g++ or c++, or clang++ on a Mac. */
async function hasCompiler() {
  const names = [
    "g++",
    "c++",
    ...(process.platform === "darwin" ? ["clang++"] : []),
  ];
  for (const name of names)
    // (run, not only found: a Mac's /usr/bin/c++ is there without the tools, and fails)
    if ((await run(name, ["--version"])).code === 0) return true;
  return false;
}

/**
 * What to tell the user where a board's port could not be opened for want of
 * permission, on Linux: a group to join, and brltty, which takes CH340 boards on Ubuntu.
 * Nothing elsewhere, or for another failure.
 */
export function portHint(output, platform) {
  if (
    platform !== "linux" ||
    !/Permission denied|Errno 13|EACCES/i.test(String(output))
  )
    return "";
  return "\nThe user has no permission to open the board's port. They add themselves to the group that may (sudo usermod -aG dialout $USER on Debian, Ubuntu and Fedora; uucp in place of dialout on Arch), then log out and back in. On Ubuntu, brltty can take a board with a CH340 chip (1a86:7523) as it is plugged in: sudo apt remove brltty.";
}

/** clang-format, put in PlatformIO's Python the first time it is wanted: its command. */
async function clangFormat() {
  const home = venv();
  await platformio();
  const command = binOf(home, "clang-format");
  const marker = path.join(home, "enclose.json");
  const said = readJson(marker) ?? {};
  if (said.clangFormat === CLANG_FORMAT && fs.existsSync(command))
    return command;
  console.log(`Putting clang-format ${CLANG_FORMAT} beside PlatformIO, once.`);
  const put = await run(binOf(home, "python"), [
    "-m",
    "pip",
    "install",
    "--quiet",
    "--disable-pip-version-check",
    `clang-format==${CLANG_FORMAT}`,
  ]);
  if (put.code !== 0 || !fs.existsSync(command))
    stop(
      `Could not put clang-format in: ${put.output.trim().split("\n").at(-1)}`,
    );
  writeJson(marker, { ...said, clangFormat: CLANG_FORMAT });
  return command;
}

/** The files of a firmware's code that are formatted: its own, and its tests. */
const formatted = (dir) =>
  [...sourceFiles(dir), ...testFiles(dir)].filter(
    (file) =>
      /\.(c|cc|cpp|h|hh|hpp|ino)$/.test(file) &&
      !/^(lib|include)\/enclose\//.test(file),
  );

/** Those of a firmware's files clang-format would change: what is not formatted. */
async function unformatted(dir) {
  const command = await clangFormat();
  const out = [];
  for (const file of formatted(dir)) {
    const ran = await run(
      command,
      ["--style=file", "--dry-run", "--Werror", file],
      {
        cwd: dir,
      },
    );
    if (ran.code !== 0) out.push(file);
  }
  return out;
}

/** PlatformIO's command, run in a firmware's folder, its output in build/<what>.log. */
async function pio(dir, args, what, env = {}) {
  const command = await platformio();
  fs.mkdirSync(path.join(dir, "build"), { recursive: true });
  return run(command, args, {
    cwd: dir,
    env,
    log: path.join(dir, "build", `${what}.log`),
  });
}

/** Where a firmware's board's build is, and its chip on it: null where it has none. */
function boardOf(root, config) {
  const board = config.board;
  if (!board?.file || !board?.chip) return null;
  const name = path.basename(board.file).replace(/\.circuit\.tsx$/, "");
  return {
    ...board,
    name,
    circuit: path.join(
      root,
      path.dirname(board.file),
      "build",
      `${name}.circuit.json`,
    ),
  };
}

/** The platform a firmware's device environment is built on. */
const platformOf = (dir, env) =>
  valueOf(
    parseIni(readText(path.join(dir, "platformio.ini"))),
    env,
    "platform",
  )[0] ?? null;
const readText = (file) => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** Make the pins header again from the board as built: what it found, or why not. */
function writePins(dir, root, config) {
  const board = boardOf(root, config);
  if (!board) return { ok: false, why: "no board" };
  const circuit = readJson(board.circuit);
  if (!circuit)
    return {
      ok: false,
      why: `${path.relative(root, board.circuit)} is not there: build the board first (kit/board.mjs).`,
    };
  const map = pinMap(circuit, board.chip, platformOf(dir, config.env));
  if (!map)
    return {
      ok: false,
      why: `${board.file} has no part called ${board.chip}.`,
    };
  const header = pinsHeader(map, board.file);
  const file = path.join(dir, "include", "enclose", "pins.h");
  if (readText(file) !== header) writeWhole(file, header);
  writeJson(path.join(dir, "build", "pins.json"), {
    format: FORMAT,
    at: new Date().toISOString(),
    board: board.file,
    revision: board.revision ?? null,
    ...map,
  });
  return { ok: true, map };
}

/** The flags the version header falls back on, where a build is not made by this. */
const VERSION_HEADER = `// What this firmware is, stamped in by Enclose when it builds it (kit/firmware.mjs):
// these are only what it is called where it is built some other way. Do not edit.
#pragma once

#ifndef ENCLOSE_FIRMWARE_NAME
#define ENCLOSE_FIRMWARE_NAME "firmware"
#endif
#ifndef ENCLOSE_FIRMWARE_VERSION
#define ENCLOSE_FIRMWARE_VERSION "0.0.0-dev"
#endif
#ifndef ENCLOSE_BOARD_REVISION
#define ENCLOSE_BOARD_REVISION "?"
#endif
#ifndef ENCLOSE_SOURCE_HASH
#define ENCLOSE_SOURCE_HASH "unknown"
#endif
`;

const CHANGELOG = `# Changelog

All notable changes to this firmware are written here, as [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
has them, and it is versioned by [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]
`;

/** The files every firmware has, that are not there yet. */
function scaffold(dir, name, config) {
  const write = (file, text) => {
    const at = path.join(dir, file);
    if (!fs.existsSync(at)) writeWhole(at, text);
  };
  for (const folder of ["src", "include", "lib", "test"])
    fs.mkdirSync(path.join(dir, folder), { recursive: true });
  write(".gitignore", ".pio/\nbuild/\ninclude/secrets.h\n");
  write("CHANGELOG.md", CHANGELOG);
  write(
    path.join("include", "enclose", "version.h"),
    VERSION_HEADER.replace('"firmware"', JSON.stringify(name)),
  );
  write("flags.json", `${JSON.stringify({ flags: [] }, null, 2)}\n`);
  write("firmware.json", `${JSON.stringify(config, null, 2)}\n`);
  write(path.join("include", "config.h"), CONFIG_HEADER);
  writeOwn(dir);
}

/** The firmware's own settings, as a header to begin with. */
const CONFIG_HEADER = `// What this firmware is set to: timings, thresholds, addresses. A name for each number
// the code uses, said once, here. Never a secret (a Wi-Fi password, a key): the code
// reads each with enclose::secret("NAME"), and the app sends it to the board.
#pragma once
`;

/** main.cpp to begin an Arduino firmware with: it makes the modules and runs them. */
const MAIN = (
  name,
) => `// ${name}: makes its modules and runs them. Nothing else goes here (kit/firmware.md).
#include <Arduino.h>
#include <enclose.h>

// Each module does one job, in src/<job>.h and .cpp: add it here, and to the loop.
enclose::Loop app;

void setup() {
  enclose::start();
  app.begin();
}

void loop() {
  app.tick();
}
`;

/**
 * What a build is stamped with, in PlatformIO's build flags. A release's build keeps its
 * map too (`mapFor`, the env it is built for), written where the build's other files are:
 * by a path from the firmware's folder, where PlatformIO runs, and not by ${BUILD_DIR},
 * which is the whole path and is split at any space in it (a group named "Sound speaker").
 */
export function stamp(name, version, revision, hash, mapFor = null) {
  const quoted = (text) => `\\"${String(text).replace(/[^\w.+-]/g, "")}\\"`;
  return [
    `-DENCLOSE_FIRMWARE_NAME=${quoted(name)}`,
    `-DENCLOSE_FIRMWARE_VERSION=${quoted(version)}`,
    `-DENCLOSE_BOARD_REVISION=${quoted(revision ?? "?")}`,
    `-DENCLOSE_SOURCE_HASH=${quoted(hash.slice(0, 16))}`,
    ...(mapFor ? [`-Wl,-Map,.pio/build/${mapFor}/firmware.map`] : []),
  ].join(" ");
}

/** What a build made, of the files a board is written with or a release keeps. */
const MADE = [
  "firmware.bin",
  "firmware.hex",
  "firmware.uf2",
  "firmware.elf",
  "firmware.map",
  "bootloader.bin",
  "partitions.bin",
  "program",
];

/** Build a firmware: what came of it, as build/build.json has it. */
async function build(
  dir,
  name,
  root,
  config,
  { env, release, version: given } = {},
) {
  const which = env ?? config.env;
  writeOwn(dir);
  const pins = writePins(dir, root, config);
  const ini = parseIni(readText(path.join(dir, "platformio.ini")));
  if (!ini.size) stop(`${FOLDER}/${name} has no platformio.ini.`);
  if (!envsOf(ini).includes(which))
    stop(
      `platformio.ini has no [env:${which}]: it has ${envsOf(ini).join(", ") || "none"}.`,
    );
  const unpinned = unpinnedIn(ini);
  const hash = sourceHash(dir);
  const version = given ?? buildVersion(config.version, hash, releasesOf(dir));
  const began = Date.now();
  const epoch = release
    ? String(Math.floor(began / 1000))
    : process.env.SOURCE_DATE_EPOCH;
  const ran = await pio(dir, ["run", "-e", which], "build", {
    PLATFORMIO_BUILD_FLAGS: stamp(
      name,
      version,
      config.board?.revision,
      hash,
      release ? which : null,
    ),
    ...(epoch ? { SOURCE_DATE_EPOCH: epoch } : {}),
  });
  const out = path.join(dir, ".pio", "build", which);
  const said = diagnosticsOf(ran.output);
  const result = {
    format: FORMAT,
    at: new Date(began).toISOString(),
    seconds: Math.round((Date.now() - began) / 100) / 10,
    env: which,
    ok: ran.code === 0,
    version,
    sourceHash: hash,
    // the board's revision it was built for
    revision: config.board?.revision ?? null,
    ...sizesOf(ran.output),
    errors: said.errors,
    moreErrors: said.more,
    warnings: said.warnings,
    unpinned,
    pattern: (() => {
      const own = ownCode(dir);
      return patternProblems(
        own.files,
        own.tests,
        readText(path.join(dir, "platformio.ini")),
      ).problems.length;
    })(),
    pins: pins.ok ? pins.map.pins.length : null,
    files:
      ran.code === 0
        ? MADE.filter((file) => fs.existsSync(path.join(out, file)))
        : [],
  };
  if (!release) writeJson(path.join(dir, "build", "build.json"), result);
  logged(dir, release ? "release-build" : "build", {
    ok: result.ok,
    env: which,
    version,
    errors: said.errors.length + said.more,
  });
  return { result, out, epoch, ran };
}

/** Where a release's files are put to be written to a board from: PlatformIO's, by env. */
const STAGED = path.join(".pio", "release");

/**
 * A release's files put where PlatformIO writes a board from, as they were kept: each
 * checked against the hash its manifest has of it, so that what is written is what was
 * released.
 */
export function stageRelease(dir, release, env, again = false) {
  const from = path.join(dir, "releases", release.version);
  const staged = path.join(dir, STAGED);
  if (!again) {
    fs.rmSync(staged, { recursive: true, force: true });
    // PlatformIO empties a build folder that is not marked as this project's: the mark
    // of the folder it builds in is the same
    const mark = path.join(dir, ".pio", "build", "project.checksum");
    if (fs.existsSync(mark))
      copyTo(mark, path.join(staged, "project.checksum"));
  }
  for (const file of release.files ?? []) {
    const at = path.join(from, file.name);
    if (!fs.existsSync(at))
      return {
        ok: false,
        why: `Release ${release.version} has lost ${file.name}: it cannot be written as it was.`,
      };
    if (sha256(at) !== file.sha256)
      return {
        ok: false,
        why: `${file.name} of release ${release.version} is not what was released (its hash has changed): it is not written.`,
      };
    copyTo(at, path.join(staged, env, file.name));
  }
  if (!(release.files ?? []).length)
    return { ok: false, why: `Release ${release.version} kept no files.` };
  return { ok: true, dir: staged };
}

/** A build's outcome, in a few lines. */
function sayBuild(result, name) {
  const lines = [];
  const size = (label, one) =>
    one
      ? `${label} ${one.used} of ${one.total} bytes (${Math.round((one.used / one.total) * 1000) / 10}%)`
      : null;
  if (result.ok) {
    lines.push(
      `Built ${name} ${result.version} (${result.env}) in ${result.seconds} s.`,
    );
    const sizes = [size("RAM", result.ram), size("flash", result.flash)].filter(
      Boolean,
    );
    if (sizes.length) lines.push(sizes.join(", ") + ".");
  } else {
    lines.push(`${name} did not build (${result.env}).`);
    for (const one of result.errors)
      lines.push(
        `  ${one.file ? `${one.file}:${one.line}${one.column ? `:${one.column}` : ""}: ` : ""}${one.message}`,
      );
    if (result.moreErrors) lines.push(`  and ${result.moreErrors} more errors`);
    if (!result.errors.length)
      lines.push("  It said no error the kit could find: see build/build.log.");
  }
  if (result.warnings)
    lines.push(`${result.warnings} warnings: see build/build.log.`);
  if (result.unpinned.length)
    lines.push(
      `Not pinned to one version (pin it, @x.y.z): ${result.unpinned.map((one) => one.spec).join(", ")}.`,
    );
  if (result.pattern)
    lines.push(
      `${result.pattern} place${result.pattern === 1 ? "" : "s"} not as the Enclose pattern has it: run check.`,
    );
  return lines.join("\n");
}

/** The ports a board could be on, as PlatformIO lists them: those that are USB first. */
async function devices(dir) {
  const ran = await pio(dir, ["device", "list", "--json-output"], "devices");
  let said = [];
  try {
    said = JSON.parse(ran.output.slice(ran.output.indexOf("[")));
  } catch {
    said = [];
  }
  return said
    .map((one) => ({
      port: one.port,
      description: one.description,
      hwid: one.hwid,
      usb: /VID:PID/i.test(one.hwid ?? ""),
    }))
    .sort((a, b) => Number(b.usb) - Number(a.usb));
}

/** The flags a firmware has, as flags.json has them. */
const flagsOf = (dir) =>
  (readJson(path.join(dir, "flags.json"), { flags: [] }).flags ?? []).filter(
    (one) => one && typeof one.id === "string",
  );
const writeFlags = (dir, flags) =>
  writeJson(path.join(dir, "flags.json"), { flags });

/** Read what a board says on its serial port, with the Python PlatformIO is in. */
const MONITOR = `
import sys, time, serial
import json
port, baud, seconds, until, reset = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), sys.argv[4], sys.argv[5] == "1"
sending = json.loads(sys.argv[6]) if len(sys.argv) > 6 else []
s = serial.Serial()
s.port = port
s.baudrate = baud
s.timeout = 0.2
s.dtr = False
s.rts = False
s.open()
if reset:
    s.rts = True; time.sleep(0.1); s.rts = False
if sending:
    time.sleep(0.3)
    for line in sending:
        s.write((line + "\n").encode("utf-8"))
end = time.time() + seconds
seen = ""
while time.time() < end:
    chunk = s.read(4096)
    if chunk:
        text = chunk.decode("utf-8", "replace")
        sys.stdout.write(text); sys.stdout.flush()
        seen = (seen + text)[-65536:]
        if until and until in seen:
            break
s.close()
`;

async function main(args) {
  const [command, ...rest] = args;
  const given = positional(rest);
  switch (command) {
    case "init": {
      const { dir, name } = firmwareDir(given[0]);
      const platform = option(rest, "platform");
      const board = option(rest, "board");
      if (!platform || !board)
        stop(
          "Say what it is built for: --platform <name@x.y.z> --board <PlatformIO board id>, and --framework where it has one (arduino, espidf, zephyr...).",
        );
      if (!pinned(platform))
        stop(
          `Pin the platform to one version: ${platform}@x.y.z (pio pkg show platformio/<name> says the latest).`,
        );
      const framework = option(rest, "framework");
      const pcb = option(rest, "pcb");
      const chip = option(rest, "chip");
      if (fs.existsSync(path.join(dir, "platformio.ini")))
        stop(`${FOLDER}/${name} has a platformio.ini already.`);
      scaffold(dir, name, {
        format: FORMAT,
        version: "0.0.0",
        env: "device",
        board:
          pcb && chip
            ? { file: pcb, chip, revision: option(rest, "revision") || "A" }
            : null,
        imported: null,
      });
      writeWhole(
        path.join(dir, "platformio.ini"),
        [
          "; Built by Enclose with kit/firmware.mjs. Pin everything to one version (@x.y.z).",
          "[platformio]",
          "default_envs = device",
          "",
          "[env:device]",
          `platform = ${platform}`,
          `board = ${board}`,
          ...(framework ? [`framework = ${framework}`] : []),
          "monitor_speed = 115200",
          "build_flags = -Wall",
          "",
          "; The tests, run on this computer: what is in lib/, without the chip.",
          "[env:native]",
          `platform = ${NATIVE}`,
          "test_framework = unity",
          "",
        ].join("\n"),
      );
      if (
        framework === "arduino" &&
        !fs.existsSync(path.join(dir, "src", "main.cpp"))
      )
        writeWhole(path.join(dir, "src", "main.cpp"), MAIN(name));
      logged(dir, "init", { ok: true });
      console.log(`Made ${FOLDER}/${name}, for ${board} on ${platform}.`);
      if (pcb && chip) {
        const pins = writePins(
          dir,
          path.dirname(path.dirname(dir)),
          configOf(dir),
        );
        console.log(
          pins.ok ? `Pins from ${pcb}: ${pins.map.pins.length}.` : pins.why,
        );
      }
      return;
    }

    case "import": {
      const from = given[0] && path.resolve(given[0]);
      if (!from || !fs.statSync(from, { throwIfNoEntry: false })?.isDirectory())
        stop(
          "Say the folder the firmware is in, and what to call it here: import <folder> <name>.",
        );
      const { dir, name } = firmwareDir(given[1]);
      if (fs.existsSync(path.join(dir, "original")))
        stop(
          `${FOLDER}/${name} has an original/ already: it was brought in before.`,
        );
      if (path.resolve(from).startsWith(path.resolve(dir)))
        stop("Bring a firmware in from outside its folder here.");
      const kind = kindOf(from);
      const skipped = copyIn(from, path.join(dir, "original"));
      scaffold(dir, name, {
        format: FORMAT,
        version: "0.0.0",
        env: "device",
        board: null,
        imported: { from, kind, at: new Date().toISOString() },
      });
      const ini =
        kind === "platformio"
          ? parseIni(readText(path.join(from, "platformio.ini")))
          : null;
      const report = {
        format: FORMAT,
        at: new Date().toISOString(),
        from,
        kind,
        files: sourceFilesAll(path.join(dir, "original")).length,
        skipped: skipped.map((file) => path.relative(from, file)),
        envs: ini
          ? envsOf(ini).map((env) => ({
              env,
              platform: valueOf(ini, env, "platform")[0] ?? null,
              board: valueOf(ini, env, "board")[0] ?? null,
              framework: valueOf(ini, env, "framework")[0] ?? null,
            }))
          : [],
        unpinned: ini ? unpinnedIn(ini) : [],
      };
      writeJson(path.join(dir, "build", "import.json"), report);
      logged(dir, "import", { ok: true, kind });
      console.log(
        [
          `Brought ${from} in as ${FOLDER}/${name}: ${kind}, ${report.files} file${report.files === 1 ? "" : "s"}, as it was, in original/.`,
          ...(skipped.length
            ? [
                `Left out (too big, or a link to nothing or up to a folder it is in): ${report.skipped.join(", ")}.`,
              ]
            : []),
          ...report.envs.map((one) =>
            `  [env:${one.env}] ${one.platform ?? "?"} ${one.board ?? ""} ${one.framework ?? ""}`.trimEnd(),
          ),
          "Leave original/ as it is. Port it as kit/firmware.md says: build it as it was first, then the same behaviour, then each improvement on its own.",
        ].join("\n"),
      );
      return;
    }

    case "pins": {
      const { dir, name, root } = firmwareDir(given[0]);
      const config = configOf(dir);
      const pins = writePins(dir, root, config);
      if (!pins.ok)
        stop(
          pins.why === "no board"
            ? `${name}'s firmware.json names no board: set "board": { "file": "pcb/<name>.circuit.tsx", "chip": "U1", "revision": "A" }.`
            : pins.why,
        );
      logged(dir, "pins", { ok: true, pins: pins.map.pins.length });
      console.log(
        `include/enclose/pins.h: ${pins.map.pins.length} pins of ${pins.map.chip}.`,
      );
      for (const one of pins.map.pins)
        console.log(
          `  PIN_${one.signal} = ${one.code} (${[one.net && `net ${one.net}`, ...one.to].filter(Boolean).join(", ")})${one.notes.length ? `  ! ${one.notes.join("; ")}` : ""}`,
        );
      if (pins.map.unwired.length)
        console.log(`Not wired: ${pins.map.unwired.join(", ")}`);
      return;
    }

    case "build": {
      const { dir, name, root } = firmwareDir(given[0]);
      const config = configOf(dir);
      const { result } = await build(dir, name, root, config, {
        env: option(rest, "env") || undefined,
      });
      console.log(sayBuild(result, name));
      if (!result.ok) process.exit(1);
      return;
    }

    case "test": {
      const { dir, name } = firmwareDir(given[0]);
      configOf(dir);
      writeOwn(dir);
      const env = option(rest, "env") || "native";
      const suites = fs.existsSync(path.join(dir, "test"))
        ? fs
            .readdirSync(path.join(dir, "test"))
            .filter((one) => one.startsWith("test"))
        : [];
      if (!suites.length)
        stop(
          `${name} has no tests: write them in test/test_<what>/, as kit/firmware.md says.`,
        );
      // (the native platform builds them with this computer's own compiler, which a
      // desktop Linux often has not: said so, rather than no tests at all)
      if (platformOf(dir, env)?.startsWith("native") && !(await hasCompiler()))
        stop(compilerWanted(process.platform));
      const report = path.join(dir, "build", "test-report.json");
      fs.rmSync(report, { force: true });
      const began = Date.now();
      const ran = await pio(
        dir,
        ["test", "-e", env, "--json-output-path", report],
        "test",
      );
      const tests = testsOf(readJson(report));
      const result = {
        format: FORMAT,
        at: new Date(began).toISOString(),
        env,
        ok: ran.code === 0 && tests.failed === 0 && tests.errored === 0,
        sourceHash: sourceHash(dir, true),
        ...tests,
      };
      if (!readJson(report)) result.errors = diagnosticsOf(ran.output).errors;
      writeJson(path.join(dir, "build", "tests.json"), result);
      logged(dir, "test", {
        ok: result.ok,
        passed: tests.passed,
        failed: tests.failed + tests.errored,
      });
      console.log(
        `${name}: ${tests.passed} passed, ${tests.failed} failed${tests.errored ? `, ${tests.errored} errored` : ""} (${env}).`,
      );
      for (const one of tests.cases.filter(
        (one) => one.status !== "PASSED" && one.status !== "SKIPPED",
      ))
        console.log(
          `  ${one.file ? `${one.file}:${one.line}: ` : ""}${one.name}: ${one.message ?? one.status}`,
        );
      for (const one of result.errors ?? [])
        console.log(
          `  ${one.file ? `${one.file}:${one.line}: ` : ""}${one.message}`,
        );
      // (with no report, none of them ran: the end of what PlatformIO said says why)
      if (!readJson(report))
        console.log(
          `No tests ran. The end of what PlatformIO said (build/test.log):\n${plain(
            ran.output,
          )
            .trim()
            .split("\n")
            .slice(-20)
            .join("\n")}`,
        );
      if (!result.ok) process.exit(1);
      return;
    }

    case "check": {
      const { dir, name } = firmwareDir(given[0]);
      const config = configOf(dir);
      const env = option(rest, "env") || config.env;
      writeOwn(dir);
      const own = ownCode(dir);
      const pattern = patternProblems(
        own.files,
        own.tests,
        readText(path.join(dir, "platformio.ini")),
      );
      const notFormatted = await unformatted(dir);
      const ran = await pio(
        dir,
        ["check", "-e", env, "--json-output", "--skip-packages"],
        "check",
      );
      const defects = defectsOf(ran.output);
      if (!defects)
        stop(`cppcheck did not run: see ${FOLDER}/${name}/build/check.log.`);
      const count = (severity) =>
        defects.filter((one) => one.severity === severity).length;
      const result = {
        format: FORMAT,
        at: new Date().toISOString(),
        env,
        ok:
          count("high") === 0 &&
          pattern.problems.length === 0 &&
          notFormatted.length === 0,
        sourceHash: sourceHash(dir),
        high: count("high"),
        medium: count("medium"),
        low: count("low"),
        defects: defects.slice(0, 100),
        pattern: pattern.problems.slice(0, 100),
        allowed: pattern.allowed,
        unformatted: notFormatted,
      };
      writeJson(path.join(dir, "build", "check.json"), result);
      logged(dir, "check", {
        ok: result.ok,
        high: result.high,
        medium: result.medium,
        pattern: pattern.problems.length,
        unformatted: notFormatted.length,
      });
      console.log(
        [
          `${name}: ${result.ok ? "as the pattern has it" : "not yet as the pattern has it"}.`,
          `Pattern: ${pattern.problems.length ? `${pattern.problems.length} to mend` : "kept"}${pattern.allowed.length ? ` (${pattern.allowed.length} line${pattern.allowed.length === 1 ? "" : "s"} let off, each with why)` : ""}.`,
          ...(pattern.problems.length ? [sayProblems(pattern.problems)] : []),
          `Format: ${notFormatted.length ? `${notFormatted.length} file${notFormatted.length === 1 ? "" : "s"} not formatted (run format): ${notFormatted.slice(0, 10).join(", ")}` : "formatted"}.`,
          `cppcheck: ${result.high} high, ${result.medium} medium, ${result.low} low.`,
          ...defects
            .filter((one) => one.severity !== "low")
            .slice(0, 30)
            .map(
              (one) =>
                `  [${one.severity}] ${one.file}:${one.line}: ${one.message}`,
            ),
        ].join("\n"),
      );
      if (!result.ok) process.exit(1);
      return;
    }

    case "format": {
      const { dir, name } = firmwareDir(given[0]);
      configOf(dir);
      writeOwn(dir);
      const command = await clangFormat();
      const files = formatted(dir);
      const before = await unformatted(dir);
      for (const file of before) {
        const ran = await run(command, ["--style=file", "-i", file], {
          cwd: dir,
        });
        if (ran.code !== 0)
          stop(`clang-format could not format ${file}: ${ran.output.trim()}`);
      }
      logged(dir, "format", { ok: true, files: before.length });
      console.log(
        before.length
          ? `${name}: formatted ${before.length} of ${files.length} files: ${before.join(", ")}.`
          : `${name}: all ${files.length} files were formatted already.`,
      );
      return;
    }

    case "latest": {
      const name = given[0];
      if (!name || !/^[\w.-]+(\/[\w.-]+)?$/.test(name))
        stop(
          "Say which package: latest platformio/espressif32, latest bblanchon/ArduinoJson.",
        );
      const ran = await pio(
        fs.mkdtempSync(path.join(os.tmpdir(), "enclose-latest-")),
        ["pkg", "show", name],
        "latest",
      );
      const head = /^\S+\s*\n\s*(\w+)\s*•\s*([\w.+-]+)\s*•/m.exec(
        plain(ran.output),
      );
      if (ran.code !== 0 || !head)
        stop(`PlatformIO's registry has no ${name}.`);
      console.log(`${name}@${head[2]} (${head[1].toLowerCase()})`);
      return;
    }

    case "devices": {
      const found = await devices(
        fs.mkdtempSync(path.join(os.tmpdir(), "enclose-devices-")),
      );
      if (!found.some((one) => one.usb))
        console.log(
          "No board on USB: is it plugged in, with a cable that carries data?",
        );
      for (const one of found)
        console.log(
          `${one.usb ? "USB " : "    "}${one.port}  ${one.description ?? ""}  ${one.usb ? one.hwid : ""}`.trimEnd(),
        );
      return;
    }

    case "flash": {
      const { dir, name, root } = firmwareDir(given[0]);
      const config = configOf(dir);
      const port = option(rest, "port");
      if (!port)
        stop(
          "Say which port the board is on: --port <port> (devices lists them).",
        );
      const wanted = option(rest, "release");
      const release =
        wanted === null
          ? null
          : (releasesOf(dir).find((one) => one.version === wanted) ??
            stop(
              `${name} has no release ${wanted || "said"}: it has ${
                releasesOf(dir)
                  .map((one) => one.version)
                  .join(", ") || "none"
              }.`,
            ));
      const env = option(rest, "env") || release?.env || config.env;
      let ran;
      let result;
      if (release) {
        // a release is written as it was kept: its own files, not built again
        const staged = stageRelease(dir, release, env);
        if (!staged.ok) stop(staged.why);
        result = { version: release.version, sourceHash: release.sourceHash };
        const write = () =>
          pio(
            dir,
            [
              "run",
              "-e",
              env,
              "-t",
              "nobuild",
              "-t",
              "upload",
              "--upload-port",
              port,
            ],
            "flash",
            { PLATFORMIO_BUILD_DIR: staged.dir },
          );
        ran = await write();
        // (emptied all the same, where the mark was not this project's as it is now: it
        // is by now, so the files are put back and it is written)
        if (ran.code !== 0 && /needed by target `nobuild'/.test(ran.output)) {
          stageRelease(dir, release, env, true);
          ran = await write();
        }
      } else {
        // built first, as it is now, so that what is written is what is said to be
        const built = await build(dir, name, root, config, { env });
        result = built.result;
        if (!result.ok) {
          console.log(sayBuild(result, name));
          process.exit(1);
        }
        ran = await pio(
          dir,
          ["run", "-e", env, "-t", "upload", "--upload-port", port],
          "flash",
          {
            PLATFORMIO_BUILD_FLAGS: stamp(
              name,
              result.version,
              config.board?.revision,
              result.sourceHash,
            ),
          },
        );
      }
      const ok = ran.code === 0;
      const record = path.join(dir, "build", "flashed.json");
      const had = readJson(record, { flashes: [] }).flashes ?? [];
      const found = (await devices(dir)).find((one) => one.port === port);
      writeJson(record, {
        format: FORMAT,
        flashes: [
          ...had,
          {
            at: new Date().toISOString(),
            ok,
            port,
            hwid: found?.hwid ?? null,
            env,
            version: result.version,
            sourceHash: result.sourceHash,
            release: !!release,
            library: release
              ? libraryOf(path.join(dir, "releases", release.version, KEPT))
              : LIBRARY_VERSION,
          },
        ].slice(-50),
      });
      logged(dir, "flash", { ok, version: result.version });
      if (!ok) {
        const last = plain(ran.output).trim().split("\n").slice(-8).join("\n");
        stop(
          `Could not write ${name} to ${port}:\n${last}${portHint(ran.output, process.platform)}`,
        );
      }
      console.log(
        `Wrote ${name} ${result.version}${release ? ", as it was released," : ""} to the board on ${port}.`,
      );
      // (its secrets are the board's, sent by the app: never in what was written)
      const secrets = secretsOf(
        ownCode(dir)
          .files.map(({ text }) => text)
          .join("\n"),
      );
      if (secrets.length)
        console.log(
          `It reads secrets: ${secrets.join(", ")}. Send them to the board now with the app's send_secrets tool (firmware ${name}, port ${port}); ask the user for any not kept yet with ask_secret.`,
        );
      // (the tests for the board are part of the firmware: a nudge where it has none)
      const tests = benchOf(dir);
      console.log(
        tests.length
          ? `Its tests for the board (bench/): ${tests.map((one) => one.id ?? one.file).join(", ")}. Try a new one with bench ${name} run <id> --port ${port}.`
          : `It has no tests for the board yet: write one in bench/ for each thing it drives, as kit/firmware.md says (Tests for the board).`,
      );
      return;
    }

    case "monitor": {
      const port = option(rest, "port");
      if (!port) stop("Say which port: --port <port> (devices lists them).");
      const seconds = Math.min(
        120,
        Math.max(1, numberOf(option(rest, "seconds"), 10)),
      );
      const until = option(rest, "until") || "";
      const at = given[0] ? firmwareDir(given[0]) : null;
      // (a baud that is no number is not one: the firmware's, or 115200)
      const baud = Math.round(
        [
          option(rest, "baud"),
          at &&
            valueOf(
              parseIni(readText(path.join(at.dir, "platformio.ini"))),
              configOf(at.dir).env,
              "monitor_speed",
            )[0],
        ]
          .map((one) => numberOf(one, 0))
          .find((one) => one > 0) ?? 115200,
      );
      await platformio();
      const ran = await run(binOf(venv(), "python"), [
        "-c",
        MONITOR,
        port,
        String(baud),
        String(seconds),
        until,
        has(rest, "reset") ? "1" : "0",
        JSON.stringify(option(rest, "send") ? [option(rest, "send")] : []),
      ]);
      const lines = plain(ran.output).replace(/\r/g, "").split("\n");
      if (at) {
        writeWhole(path.join(at.dir, "build", "monitor.log"), ran.output);
        logged(at.dir, "monitor", { ok: ran.code === 0, seconds });
      }
      if (ran.code !== 0)
        stop(
          `Could not read ${port}: ${lines.filter(Boolean).at(-1) ?? ""}${portHint(ran.output, process.platform)}`,
        );
      const shown = lines.slice(-150);
      console.log(
        `${port} at ${baud} baud, for up to ${seconds} s${until ? ` or until "${until}"` : ""}:${lines.length > shown.length ? ` (the last ${shown.length} lines)` : ""}`,
      );
      console.log(shown.join("\n"));
      return;
    }

    case "flag": {
      const { dir, name } = firmwareDir(given[0]);
      configOf(dir);
      const what = given[1] ?? "list";
      const flags = flagsOf(dir);
      if (what === "list") {
        if (!flags.length) return console.log(`${name} has no flags.`);
        const order = (one) =>
          SEVERITIES.indexOf(one.severity) + (one.decision ? 10 : 0);
        // each with its detail, where it has one: what it is about, at length
        console.log(
          flags
            .sort((a, b) => order(a) - order(b))
            .map((one) =>
              one.detail
                ? `${cardOf(one)}\n  Detail: ${one.detail}`
                : cardOf(one),
            )
            .join("\n\n"),
        );
        return;
      }
      if (what === "add") {
        const flag = {
          title: option(rest, "title") ?? "",
          why: option(rest, "why") ?? "",
          severity: option(rest, "severity") ?? "",
          board: option(rest, "board") ?? "",
          firmware: option(rest, "firmware") || null,
          detail: option(rest, "detail") || null,
        };
        const problems = flagProblems(flag);
        if (problems.length) stop(`Not raised: ${problems.join(" ")}`);
        let id = slugOf(flag.title);
        while (flags.some((one) => one.id === id)) id += "-2";
        const raised = {
          id,
          title: flag.title.trim(),
          why: flag.why.trim(),
          severity: flag.severity,
          board: flag.board.trim(),
          firmware: flag.firmware?.trim() || null,
          detail: flag.detail?.trim() || null,
          pin: option(rest, "pin") || null,
          decision: null,
          done: false,
          raised: new Date().toISOString(),
          decided: null,
        };
        writeFlags(dir, [...flags, raised]);
        logged(dir, "flag", { ok: true, severity: raised.severity });
        console.log(cardOf(raised));
        return;
      }
      const id = given[2];
      const flag = flags.find((one) => one.id === id);
      if (!flag)
        stop(
          `${name} has no flag ${id ?? ""}: flag ${name} list says which it has.`,
        );
      if (what === "decide") {
        const decision = given[3];
        if (!DECISIONS.includes(decision))
          stop(`Decide one of ${DECISIONS.join(", ")}.`);
        if (decision === "firmware" && !flag.firmware)
          stop("This one has no way round it in firmware.");
        Object.assign(flag, {
          decision,
          decided: new Date().toISOString(),
          done: decision === "leave",
        });
        // (for the app to count, as it counts the rest: what was decided, not of what)
        logged(dir, "decide", { ok: true, decision });
      } else if (what === "done") {
        if (!flag.decision)
          stop("It has not been decided yet: the user decides.");
        flag.done = true;
      } else if (what === "remove") {
        flags.splice(flags.indexOf(flag), 1);
      } else stop("flag add, list, decide, done or remove.");
      writeFlags(dir, flags);
      console.log(what === "remove" ? `Removed ${id}.` : cardOf(flag));
      return;
    }

    case "release": {
      const { dir, name, root } = firmwareDir(given[0]);
      const config = configOf(dir);
      const version = given[1];
      if (!isVersion(version) || version.includes("+"))
        stop(
          "Say the version to release, by Semantic Versioning: 1.0.0, 1.2.3, 2.0.0-rc.1.",
        );
      if (
        compareVersions(version, config.version) <= 0 &&
        config.version !== "0.0.0"
      )
        stop(`${version} is not after ${config.version}, the last released.`);
      const folder = path.join(dir, "releases", version);
      if (fs.existsSync(folder)) stop(`${version} is released already.`);
      const blocking = flagsOf(dir).filter(
        (one) => one.severity === "breaks" && !one.decision,
      );
      if (blocking.length && !has(rest, "anyway"))
        stop(
          `The user has not decided ${blocking.map((one) => `"${one.title}"`).join(", ")}, which break${blocking.length === 1 ? "s" : ""} the board: a release waits for that.`,
        );
      const ini = parseIni(readText(path.join(dir, "platformio.ini")));
      const unpinned = unpinnedIn(ini);
      if (unpinned.length)
        stop(
          `A release is built from what is pinned to one version: ${unpinned.map((one) => one.spec).join(", ")} is not.`,
        );
      const today = new Date();
      const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      const changelog = rolledChangelog(
        readText(path.join(dir, "CHANGELOG.md")),
        version,
        date,
      );
      if (!changelog)
        stop(
          "CHANGELOG.md has nothing under ## [Unreleased]: say what changed (Added, Changed, Fixed, Removed) first.",
        );
      // (with no test written there is none to run: check holds the logic to having them)
      if (envsOf(ini).includes("native") && testFiles(dir).length) {
        const tests = readJson(path.join(dir, "build", "tests.json"));
        if (!tests?.ok || tests.sourceHash !== sourceHash(dir, true))
          stop(
            "Run the tests on the firmware as it is now, and have them pass, before releasing it.",
          );
      }
      const checked = readJson(path.join(dir, "build", "check.json"));
      writeOwn(dir);
      if (!checked?.ok || checked.sourceHash !== sourceHash(dir))
        stop(
          "Run check on the firmware as it is now, and have it pass (the pattern kept, the code formatted, no high defects), before releasing it.",
        );
      const { result, out, epoch } = await build(dir, name, root, config, {
        release: true,
        version,
      });
      if (!result.ok) {
        console.log(sayBuild(result, name));
        process.exit(1);
      }
      const listed = await pio(
        dir,
        ["pkg", "list", "-e", config.env],
        "packages",
      );
      const { platform, packages, libraries } = packagesOf(listed.output);
      const licensed = libraries.map((one) => {
        const said = readJson(
          path.join(
            dir,
            ".pio",
            "libdeps",
            config.env,
            one.name,
            "library.json",
          ),
        );
        return {
          ...one,
          license: typeof said?.license === "string" ? said.license : null,
        };
      });
      fs.mkdirSync(folder, { recursive: true });
      const files = [];
      for (const file of result.files) {
        const at = path.join(out, file);
        fs.copyFileSync(at, path.join(folder, file));
        files.push({
          name: file,
          size: fs.statSync(at).size,
          sha256: sha256(at),
        });
      }
      // the code it was built from, for a draft after it to be given up for
      for (const file of keptFiles(dir))
        copyTo(path.join(dir, file), path.join(folder, KEPT, file));
      writeWhole(path.join(folder, KEPT, "CHANGELOG.md"), changelog);
      const at = new Date().toISOString();
      const manifest = {
        format: FORMAT,
        name,
        version,
        at,
        env: config.env,
        sourceHash: result.sourceHash,
        sourceDateEpoch: epoch ? Number(epoch) : null,
        board: config.board,
        compatible: (option(rest, "compatible") || config.board?.revision || "")
          .split(",")
          .map((one) => one.trim())
          .filter(Boolean),
        ram: result.ram,
        flash: result.flash,
        toolchain: { platformio: PLATFORMIO, platform, packages },
        libraries: licensed,
        files,
      };
      writeJson(
        path.join(folder, "sbom.cdx.json"),
        sbomOf({ name, version, at, platform, packages, libraries: licensed }),
      );
      writeWhole(
        path.join(folder, "SHA256SUMS"),
        files.map((one) => `${one.sha256}  ${one.name}\n`).join(""),
      );
      writeWhole(path.join(dir, "CHANGELOG.md"), changelog);
      const own = readJson(path.join(dir, "firmware.json"), {});
      writeJson(path.join(dir, "firmware.json"), { ...own, version });
      // last: what the app goes by, so that the rest is there by the time it looks
      writeJson(path.join(folder, "manifest.json"), manifest);
      logged(dir, "release", { ok: true, version });
      console.log(
        `Released ${name} ${version}: ${files.map((one) => one.name).join(", ")}, with its manifest, SHA256SUMS, SBOM and the code it was built from, in releases/${version}/.`,
      );
      return;
    }

    case "discard": {
      const { dir, name } = firmwareDir(given[0]);
      const config = configOf(dir);
      const releases = releasesOf(dir);
      const last =
        releases.find((one) => one.version === config.version) ??
        releases.at(-1);
      if (!last)
        stop(
          `${name} has no release to go back to: its draft is all there is of it.`,
        );
      if (last.sourceHash === sourceHash(dir)) {
        console.log(
          `${name} has no draft: its code is ${last.version}'s as it is.`,
        );
        return;
      }
      const kept = path.join(dir, "releases", last.version, KEPT);
      if (!fs.existsSync(kept))
        stop(
          `${last.version} was released before a release kept its code: there is nothing to put ${name} back to.`,
        );
      const draft = nextVersion(last.version);
      discardDraft(dir, kept);
      const same = sourceHash(dir) === last.sourceHash;
      logged(dir, "discard", { ok: true, version: last.version });
      console.log(
        [
          `Gave up the draft of ${name} (${draft}): its code is ${last.version}'s again${same ? "" : `, but for ${SECRETS}, which is left as it is`}.`,
          `The draft is kept in build/${DISCARDED}/ until the next one is given up.`,
        ].join("\n"),
      );
      return;
    }

    case "bench": {
      const { dir, name } = firmwareDir(given[0]);
      configOf(dir);
      const tests = benchOf(dir);
      if (given[1] === "run") {
        const id = given[2];
        const one = tests.find((test) => test.id === id);
        if (!one)
          stop(`${name} has no test ${id ?? ""}: bench ${name} lists them.`);
        if (one.problems.length) stop(`Not run: ${one.problems.join(" ")}`);
        const port = option(rest, "port");
        if (!port) stop("Say which port: --port <port> (devices lists them).");
        const { test } = one;
        const seconds = test.seconds ?? (test.run ? BENCH.script : BENCH.board);
        await platformio();
        const python = binOf(venv(), "python");
        if (test.run) {
          const [command, ...words] = test.run.map((word) =>
            word.replaceAll("{port}", port).replaceAll("{python}", python),
          );
          // (stopped, and all it started, once its time is up: as the app stops it)
          const ran = await new Promise((done) => {
            const child = spawn(command, words, {
              cwd: path.join(dir, BENCH.folder),
              env: {
                ...process.env,
                ENCLOSE_PORT: port,
                PYTHONUNBUFFERED: "1",
              },
              stdio: ["ignore", "pipe", "pipe"],
              detached: process.platform !== "win32",
            });
            let output = "";
            child.stdout.on("data", (chunk) => (output += chunk));
            child.stderr.on("data", (chunk) => (output += chunk));
            const late = setTimeout(() => {
              output += `\n(stopped after ${seconds} s)`;
              try {
                process.kill(-child.pid, "SIGTERM");
              } catch {
                child.kill();
              }
            }, seconds * 1000);
            child.on("error", (error) => {
              clearTimeout(late);
              done({ code: null, output: `${output}${error.message}` });
            });
            child.on("close", (code) => {
              clearTimeout(late);
              done({ code, output });
            });
          });
          console.log(plain(ran.output).split("\n").slice(-150).join("\n"));
          logged(dir, "bench", { ok: ran.code === 0, script: true });
          if (ran.code !== 0)
            stop(
              `${test.name}: it ended with ${ran.code ?? "no code"}.${portHint(ran.output, process.platform)}`,
            );
          return;
        }
        const baud = Math.round(
          numberOf(
            valueOf(
              parseIni(readText(path.join(dir, "platformio.ini"))),
              configOf(dir).env,
              "monitor_speed",
            )[0],
            0,
          ) || 115200,
        );
        const ran = await run(python, [
          "-c",
          MONITOR,
          port,
          String(baud),
          String(seconds),
          test.until ?? "",
          "0",
          JSON.stringify(test.send ?? []),
        ]);
        const lines = plain(ran.output).replace(/\r/g, "").split("\n");
        logged(dir, "bench", { ok: ran.code === 0, script: false });
        if (ran.code !== 0)
          stop(
            `Could not read ${port}: ${lines.filter(Boolean).at(-1) ?? ""}${portHint(ran.output, process.platform)}`,
          );
        const heard =
          !test.until || lines.some((line) => line.includes(test.until));
        console.log(`${test.name}, on ${port}:`);
        console.log(lines.slice(-150).join("\n"));
        console.log(
          test.until
            ? heard
              ? `Done: the board said "${test.until}".`
              : `The board did not say "${test.until}" in ${seconds} s.`
            : `Done, after ${seconds} s.`,
        );
        return;
      }
      if (!tests.length)
        return console.log(
          `${name} has no tests in ${BENCH.folder}/ yet. Watch, what the board says, is the app's own.`,
        );
      console.log(
        tests
          .map(({ file, test, problems }) =>
            [
              `${file}: ${test?.name ?? "?"} (${test?.run ? "a script on this computer" : "talks to the board"})`,
              ...(test?.about ? [`  ${test.about}`] : []),
              ...problems.map((problem) => `  Wrong: ${problem}`),
            ].join("\n"),
          )
          .join("\n\n"),
      );
      if (tests.length > BENCH.most)
        console.log(
          `\nOnly the first ${BENCH.most} are shown on the Test card.`,
        );
      return;
    }

    case "status": {
      const { dir, name } = firmwareDir(given[0]);
      const config = configOf(dir);
      const built = readJson(path.join(dir, "build", "build.json"));
      const tests = readJson(path.join(dir, "build", "tests.json"));
      const checked = readJson(path.join(dir, "build", "check.json"));
      const hash = sourceHash(dir);
      const releases = releasesOf(dir);
      const flags = flagsOf(dir);
      console.log(
        [
          `${name}: released ${config.version === "0.0.0" ? "never" : config.version}${releases.length ? ` (${releases.length} releases)` : ""}; now ${buildVersion(config.version, hash, releases)}.`,
          draftOf(buildVersion(config.version, hash, releases))
            ? releases.length
              ? `Its code is a draft of ${nextVersion(config.version)}, changed since ${config.version}: release it to keep it, or discard it to go back.`
              : `Its code is a draft of ${nextVersion(config.version)}: not released yet.`
            : `Its code is ${buildVersion(config.version, hash, releases)}'s, as released: no draft.`,
          config.board
            ? `Board: ${config.board.file}, ${config.board.chip}, revision ${config.board.revision ?? "?"}.`
            : "No board linked.",
          config.imported
            ? checked?.ok && checked.sourceHash === hash
              ? "Ported into the Enclose pattern: check passes."
              : `Brought in, and not yet ported into the Enclose pattern: port it as kit/firmware.md says, then format and check it. What it was is kept in original/.`
            : null,
          built
            ? `Last build: ${built.ok ? "built" : "failed"} ${built.version}${built.sourceHash === hash ? "" : " (changed since)"}.`
            : "Not built yet.",
          tests
            ? `Tests: ${tests.passed} passed, ${tests.failed + tests.errored} failed${tests.sourceHash === sourceHash(dir, true) ? "" : " (changed since)"}.`
            : "No tests run.",
          checked
            ? `Check: ${checked.ok ? "passed" : "not passed"}${checked.sourceHash === hash ? "" : " (changed since)"}.`
            : "Not checked yet.",
          flags.length
            ? `Flags: ${flags.filter((one) => !one.decision).length} for the user to decide, ${flags.filter((one) => one.decision && !one.done).length} decided and to do.`
            : null,
          libraryLine(
            libraryOf(dir),
            (readJson(path.join(dir, "build", "flashed.json"))?.flashes ?? [])
              .filter((one) => one?.ok)
              .at(-1) ?? null,
            name,
          ),
          (() => {
            const tests = benchOf(dir);
            const wrong = tests.filter((one) => one.problems.length).length;
            return tests.length
              ? `Tests for the board (bench/): ${tests.length}${wrong ? `, ${wrong} with something wrong (bench ${name} says what)` : ""}.`
              : "No tests for the board in bench/ yet.";
          })(),
        ]
          .filter(Boolean)
          .join("\n"),
      );
      return;
    }

    default:
      stop(
        "node firmware.mjs init | import | pins | build | test | check | format | latest | devices | flash | monitor | bench | flag | release | discard | status: kit/firmware.md says how each is used.",
      );
  }
}

/** Every file in a folder, within it. */
function sourceFilesAll(dir) {
  const files = [];
  const walk = (at) => {
    for (const entry of fs.readdirSync(path.join(dir, at), {
      withFileTypes: true,
    })) {
      const relative = at ? path.join(at, entry.name) : entry.name;
      if (entry.isDirectory()) walk(relative);
      else files.push(relative);
    }
  };
  walk("");
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  await main(process.argv.slice(2));
