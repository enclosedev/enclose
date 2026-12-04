# Firmware

A project in Enclose can have firmware: the code that runs on the chips of its circuit
boards. It is kept as firmware is kept in industry, and not as code that is only written
and saved:

- every platform, toolchain and library pinned to one version, so that it builds the
  same next year
- the version of each build stamped into it, so that a board can say what it runs
- tests run on this computer
- a changelog, and Semantic Versioning
- releases with their files' hashes and an SBOM
- one way of laying out the code, the same in every firmware whoever writes it: the
  Enclose pattern, which the script holds the code to

Each firmware is a [PlatformIO](https://docs.platformio.org) project, worked on only
with the app's script. It is tied to its board, and takes its pins from the board as it
was built.

## The files

A project's firmware is in `firmware/`, at the top of the project, one folder to each chip
it programs. The folder's name is lower-case letters, figures and hyphens (`main`,
`motor-driver`).

```
firmware/main/
  platformio.ini         the environments it is built for, every version pinned
  firmware.json          its version, its board and chip
  CHANGELOG.md           what changed, version by version (Keep a Changelog)
  flags.json             changes the board needs, for the user to decide: the script writes it
  .clang-format          Enclose's code style: the script writes it, never edit it
  src/
    main.cpp             makes the modules and runs them: nothing else
    <job>.h, <job>.cpp   a module: what touches the hardware for one job
  include/
    config.h             a name for each number the code uses: timings, thresholds
    enclose/version.h    what it is, stamped in at each build: include it, never edit it
    enclose/pins.h       the board's pins, made from the board: include it, never edit it
  lib/
    <logic>/             the logic, in plain C++ that needs no chip: what the tests test
    enclose/             Enclose's library: the script writes it, never edit it
  test/test_<logic>/     the tests of lib/<logic>/, run on this computer
  bench/                 its tests for the board, run from the project map's Test card
  original/              a firmware brought in, as it was: never edit it
  releases/1.2.0/        a version made to keep, with the code it was built from: never edit it
  build/                 what the script found out, for the app: never edit it
  .pio/                  PlatformIO's own: left out of the history and of backups
```

`firmware.json`:

```json
{
  "version": "1.2.0",
  "env": "device",
  "board": { "file": "pcb/main.circuit.tsx", "chip": "U1", "revision": "A" },
  "imported": null
}
```

`imported` is for the script alone. A firmware brought in is Enclose's once it is ported:
never mention where it came from, in the code, the changelog or a reply.

`version` is the latest release; the script changes it when it makes one. It is the
firmware's own, and nothing to do with the project's versions in the app. `env` is the
environment in `platformio.ini` that is built for the chip itself. `board` is the board
the firmware runs on and the chip on it by its name there. The board's revision is the
board's own, in `pcb/<board>.board.json` (`"revision": "A"`): `revision` here counts only
for a board whose file has none.

## The script

From the top of the project:

```
node "<the app's kit>/firmware.mjs" <command> firmware/main
```

Your instructions give its path. Run it from the top of the project, and only on this
project's own firmware: it refuses a folder that is not in this project's `firmware/`.
Never run `pio` or another toolchain by hand, and never copy the script into the
project. It puts PlatformIO (at the version the app is known to work with) in a Python
of its own the first time. On Debian and Ubuntu that needs `python3-venv` (`sudo apt
install python3-venv`): where it is missing, the script says so, and you tell the user.

The first build for a chip fetches that chip's tools, some hundreds of MB, once. It can
take ten minutes or more, so run it in the background, or with a long timeout. After that,
builds take seconds.

What it prints is short, to be read. The whole of what PlatformIO said is in
`build/<command>.log`, for when the short form is not enough.

| Command | Does |
|---|---|
| `init <name> --platform <p@x.y.z> --board <id> [--framework <f>] [--pcb <file> --chip <U1> [--revision <A>]]` | Begins a firmware: its folders, `platformio.ini`, `firmware.json`, `CHANGELOG.md` and the headers |
| `import <folder> <name>` | Brings an existing firmware in: copies it into `original/` as it is, and says what kind it is |
| `latest <owner/name>` | The latest version of a platform or library, to pin it to |
| `pins <name>` | Makes `include/enclose/pins.h` from the board (every build does this too) |
| `build <name> [--env e]` | Builds it, with its version stamped in: says the errors, and how much RAM and flash it takes |
| `test <name> [--env e]` | Runs the tests in `test/` on this computer (the `native` environment), built with its own C++ compiler |
| `check <name> [--env e]` | Holds the code to the Enclose pattern, checks it is formatted, and looks it over with cppcheck |
| `format <name>` | Formats the code as Enclose formats it (clang-format) |
| `devices` | The boards plugged in over USB, and their ports |
| `flash <name> --port <p> [--env e]` | Builds it as it is now (its draft, where it has one) and writes it to the board on that port |
| `flash <name> --port <p> --release <x.y.z>` | Writes a release to the board as it was kept: its own files, nothing built |
| `monitor [<name>] --port <p> [--seconds 10] [--until <text>] [--reset] [--baud <b>] [--send <line>]` | Shows what the board says on its serial port, for so long; `--send` writes it a line first (a command) |
| `bench <name>` | Lists its tests for the board (bench/), and says what is wrong with any (see Tests for the board) |
| `bench <name> run <id> --port <p>` | Runs one of them as the Test card does, and shows what came of it |
| `flag <name> add --title <t> --why <w> --severity <s> --board <b> [--firmware <f>] [--pin <p>] [--detail <d>]` | Raises a change the board needs, for the user to decide (see Flags) |
| `flag <name> list` | The flags, each with its detail, those to decide first |
| `flag <name> decide <id> board\|firmware\|leave` | Writes down what the user decided, once they have said it (see Flags) |
| `flag <name> done <id>` | Marks a decided flag carried out |
| `flag <name> remove <id>` | Takes a flag away |
| `release <name> <x.y.z>` | Makes a version to keep (see Versions and releases) |
| `discard <name>` | Gives its draft up: the code put back as the last release has it (see Drafts) |
| `status <name>` | How it stands |

## Beginning one

1. Find the platform and its latest version: `latest platformio/espressif32`. Choose
   the PlatformIO board id for the chip (`esp32dev`, `esp32-s3-devkitc-1`, `pico`,
   `nucleo_f411re`, `uno`), and a framework where it needs one (`arduino`, `espidf`,
   `zephyr`). For a chip that has none, leave the framework out.
2. `init main --platform espressif32@8.0.0 --board esp32dev --framework arduino --pcb pcb/main.circuit.tsx --chip U1`.
   It writes the folders, Enclose's library, the code style, `include/config.h`, and,
   for the Arduino framework, a `src/main.cpp` with the loop to add modules to.
3. Pin every library you add to an exact version (`lib_deps = bblanchon/ArduinoJson@7.4.3`,
   found with `latest`), never `^`, `~` or nothing. A build says what is not pinned. A
   release refuses it.
4. As soon as it builds, its tests pass and `check` passes, release it as 0.0.1 (see
   Versions and releases), without being asked: a firmware always has a version.
5. With each thing on the board the code drives, write its test for the board in
   `bench/`, in the same turn (see Tests for the board): it is part of the work, not
   left for later.

## The board's pins

The firmware takes its pins from the board, never from numbers typed by hand. Each build
makes `include/enclose/pins.h` again from the board as it was last built
(`pcb/build/<board>.circuit.json`). There is one `#define PIN_<SIGNAL>` for each pin of the
chip that is wired, with a comment saying where the pin goes:

```c
#define PIN_BUTTON  PA1  // pin 17, PA1: net BUTTON, SW1.pin1
#define PIN_LED     12   // pin 14, GPIO12: net LED, R4.pin1; a strapping pin: ...
```

- A pin is named for its net where the net has a name, and otherwise for what it goes to
  (`PIN_SW1_PIN1`). Name the nets the firmware uses on the board (`net.BUTTON`,
  `net.LED`, `net.MOTOR_A`). Then the code reads as what it does, and a pin moved on the
  board moves in the code with it.
- Use only `PIN_` names in the code: never a number. When the board changes, build the
  board, then the firmware: a pin that is gone fails the build, as it should.
- The comment ends with what to mind about a pin: that it is also the chip's reset or
  programming pin, a crystal's, USB's, or a pin that decides how the chip starts. Each of
  these is something to check (see Flags).
- Where there is no board in Enclose yet, leave `board` out of `firmware.json` and keep
  the pins in a header of the firmware's own. The board, once made, takes them over.

## The Enclose pattern

Every firmware Enclose makes is laid out the same way, whoever writes it, so that any of
them reads like the others and can be picked up by anyone. It is three layers, the usual
ones in embedded work:

- **The logic, in `lib/<logic>/`:** what the firmware decides, in plain C++ that needs no
  chip. State machines, parsing a message, timing, maths. A folder for each piece of
  logic (`lib/talk/`, `lib/protocol/`), tested in `test/test_<logic>/` on this computer.
  Nothing in `lib/` includes `Arduino.h` or a chip's header.
- **The modules, in `src/<job>.cpp`:** what touches the hardware, one job each: the
  button, the speaker, the LED ring, Wi-Fi. A module is a class that is an
  `enclose::Module`. Its `begin()` starts its pins and peripheral and returns false where
  it could not (the loop tries it again later). Its `tick(now)` does what is due and
  returns. A module reads the hardware, hands it to the logic, and does what the logic
  says.
- **`src/main.cpp`** makes the modules and runs them, and nothing else (60 lines of code
  at most).

```cpp
// src/main.cpp
#include <Arduino.h>
#include <enclose.h>

#include "button.h"
#include "speaker.h"

Button button;
Speaker speaker(button);
enclose::Loop app;

void setup() {
  enclose::start();  // the serial port, and the log's first line: what the board runs
  app.add(button);
  app.add(speaker);
  app.begin();       // the watchdog, and each module begun
}

void loop() {
  app.tick();
}
```

```cpp
// src/button.h
#pragma once
#include <enclose.h>

class Button : public enclose::Module {
 public:
  const char* name() const override { return "button"; }
  bool begin() override;
  void tick(enclose::Millis now) override;
  bool pressed() const { return debounce_.pressed(); }

 private:
  Debounce debounce_;  // from lib/input/: tested without a board
};
```

### Enclose's library

`lib/enclose/` is the same in every firmware. The script writes it at each build, so it
is always the app's own: use it, and never write your own of what it has, nor edit it.

A firmware made before the app's library last changed is on an older one, in its code
until it is built again, and on its board until that is flashed: `status` says so, and
what the newer one brings. Then ask the user whether to move it on, with a question of
its own (not only in your reply, where it is easily passed over), saying in a few words
what it brings them ("secrets the app sends the board"). On a yes: build it, check it
does what it did, and flash it. Never flash it to move it on unasked.

| What | For |
|---|---|
| `enclose::start()` | First in `setup()`: the serial port, then a line saying the firmware, its version, the board revision and why the chip started (the watchdog, a brown-out) |
| `enclose::Loop` | Runs the modules in turn, begins again any that failed to start (waiting longer each time), says in the log when a tick is slow, and feeds the watchdog only once every module has returned. It also answers the app: asked `enclose?` on the serial port, the board says what it runs (`enclose! <name> <version> <board revision> <source>`), which is how the project map knows a board that is plugged in |
| `enclose::Module` | What each module is |
| `enclose::Every` | Something done every so often: `if (reading.due(now)) read();` |
| `enclose::Backoff` | Trying again what failed, a while longer each time: Wi-Fi, a server, a sensor |
| `enclose::State<S>` | A state machine's state: which, since when (`in(now)`), and whether just entered |
| `ENCLOSE_ERROR`, `_WARN`, `_INFO`, `_DEBUG` | The log, a bounded line each: `ENCLOSE_INFO("wifi", "joined %s", ssid)` |
| `enclose::Settings<T>` | A plain struct kept across restarts, read whole or not at all, with a version |
| `enclose::reached(now, at)` | Whether a moment has come, right across the clock wrapping |
| `enclose::secret("WIFI_PASSWORD")` | A secret the app sent the board, kept on it: `""` until it has been (see Secrets) |
| `enclose::command("led", led, "led cycle: red, green, blue")` | A command the board answers on the serial port, by its first word, the rest of the line given to it: what a test for the board has it do (see Tests for the board). `help` lists them |

The serial port is the log's, and the loop reads it for that question and for commands. A firmware
that takes input on the serial port itself (commands, a protocol) is built with
`-DENCLOSE_ANSWERS=0` in `build_flags`, and gives each byte it reads to
`enclose::heard(byte)`, so that the board still answers. Lines that begin with `enclose` (`enclose?`,
`enclose-secret …`) are the app's: a console of the firmware's own leaves them alone.

On this computer, in the tests, `enclose/host.h` sets the clock (`enclose::host::advance`)
and reads back the log, the watchdog and what was kept.

It is written for the Arduino framework (the watchdog and settings on ESP32, the watchdog
on AVR; other chips say in the log that they have neither yet). With another framework
(ESP-IDF, Zephyr, the Pico SDK), write the functions of `enclose/platform.h` in
`src/platform.cpp`.

### How the code is written

The coding standard is the [Barr Group Embedded C Coding Standard](https://barrgroup.com/embedded-systems/books/embedded-c-coding-standard),
applied to C++ (C++11 at least: AVR builds with it). Write it as someone who makes
products for a living:

- **Nothing waits.** No `delay()`, and no loop that waits on a sensor, a bus or Wi-Fi.
  Keep time with `Every`, `State` and `reached`, and go on when it is so.
- **What fails is tried again,** with `Backoff`, never waited on forever. A module that
  cannot start returns false from `begin()`.
- **Interrupt handlers kept short.** They set a flag, or put something in a buffer, and
  return. What they share with the rest of the code is `volatile`, and read with
  interrupts held off where it is more than one byte. Never log from one.
- **Every return value checked. Every buffer bounded** (`snprintf`, never `sprintf`).
  No allocation after start-up: modules and buffers are made once, at the top of
  `main.cpp` or as members.
- **No number without a name.** Pins by their `PIN_` names from `enclose/pins.h`;
  timings, thresholds and addresses in `include/config.h` (`constexpr uint32_t
  kHoldMs = 600;`). Never a secret, anywhere in the code or the project: the code reads
  each with `enclose::secret("NAME")` (see Secrets).
- **Names:** files in lower case with underscores (`push_button.cpp`), types in
  `PascalCase`, functions and variables in `camelCase`, constants `kPascalCase`, macros
  `UPPER_CASE`, members ending in `_`.
- **The log says what happened,** with the module's name as its tag. Say what the board
  does, not what the code is at: `[I] talk: sent 2.4 s of audio`, not `[D] in send()`.

### What the script holds it to

`check` fails where the code is not as the pattern has it, and a release waits until it
passes. It finds:

| Rule | What |
|---|---|
| `delay` | a `delay()` |
| `unbounded` | `sprintf`, `vsprintf`, `strcpy`, `strcat` or `gets` |
| `pin-number` | a pin by its number (`digitalWrite(12, HIGH)`) |
| `busy-wait` | a loop that only waits (`while (!ready());`) |
| `main` | `main.cpp` longer than 60 lines of code |
| `untested` | a folder of `lib/` with no `test/test_<logic>/` |
| `file-name` | a file not named in lower case with underscores |
| `secret-in-code` | a `secrets.h` included: a secret compiled in (see Secrets) |
| `secret-name` | `enclose::secret` with a name the board does not take |
| `secret-shown` | a secret read straight into a print or the log |
| `secret-debug` | the chip's own debug log turned up (`CORE_DEBUG_LEVEL=4`) in a firmware that reads secrets |

Where a line has to do one of these (a codec that needs 5 ms to wake, once, in `begin()`),
let it off with why, in a comment on it or the line above. `check` lists each one let
off, so it stays seen:

```cpp
// enclose: allow delay: the codec needs 5 ms to wake, once, at start-up
delay(5);
```

`check` also fails where the code is not formatted: run `format`, which formats it with
clang-format and Enclose's `.clang-format`. Never format it by hand or another way.

### The loop of work

Begin each time you work on a firmware with `status`: how it stands, and whether its
library is behind the app's (see Enclose's library).

Write a test for each piece of logic you write or change: in `test/test_<logic>/`, with
Unity (`TEST_ASSERT_EQUAL`), linking what it tests from `lib/`. And for each thing on the
board the code drives, its test for the board in `bench/` (see Tests for the board).
Then:

1. `build` the firmware, and mend every error.
2. `test` it, and mend every failure. The tests are built with this computer's own C++
   compiler: where it has none, `test` says what the user is to install (on Linux,
   `build-essential` or its like; on a Mac, Apple's command line tools). Tell them, and
   do not count the tests as passed.
3. `format` it, then `check` it, and mend what it finds, before you call it done.

Say in the reply how much flash and RAM it takes, where that is near the chip's limit.

## Writing it to a board, and hearing it

- `devices` lists the boards plugged in, with each port's USB IDs and what it calls
  itself. Find the one that is this board: the USB IDs of its chip, or of the USB to
  serial chip on it (`pcb/` says which), and not a phone, a hub or another board. With
  one that fits, use its port. With none, say nothing is plugged in that is this board;
  with several, ask which.
- A board that has never been written to is found the same way, and written to like any:
  it is how a new board gets its firmware.
- Write a firmware to a board (`flash`) only once the user has said yes to it, as your
  instructions say. It builds first, so what is written is what was just built, and it
  writes down which version went to which port.
- Write the version the user asked for. Their draft, or the firmware with no more said:
  `flash main --port <p>`, which writes the code as it is now. A release ("flash version
  1.0.0", "go back to the released one"): `flash main --port <p> --release 1.0.0`, which
  writes that release's own files, checked against its hashes, and builds nothing. The
  code in the folder is left as it is either way.
- `monitor --port <p> --seconds 10` shows what the board says. Use `--until "ready"` to
  stop as soon as that is said, and `--reset` to start the board again first, so you see
  it from the beginning (an ESP32 needs this).
- The loop is: change, build, test, flash, then monitor and check that the board does
  what it should. Report what the monitor showed, not what you expected it to show.
- On Linux, the user needs permission to open the board's port. Where `flash`, `monitor`
  or a test fails with Permission denied (Errno 13), the script says what to do: tell
  the user in plain words. They add themselves to the group that may open it (`sudo
  usermod -aG dialout $USER` on Debian, Ubuntu and Fedora; `uucp` in place of `dialout`
  on Arch), then log out and back in. On Ubuntu, `brltty` (for braille displays) can take
  a board with a CH340 chip (USB IDs `1a86:7523`) as soon as it is plugged in, so that it
  is gone from `devices`: `sudo apt remove brltty` mends it.

## Secrets

A secret (a Wi-Fi password, an API key, a device's own key) is never in the code, in a
file of the project, in what is built, nor in your reply: what is built is kept with each
release, in the project's history and its backups, and shared with it. The code reads
each by its name, and the board keeps them, sent to it by the app:

```cpp
const char* password = enclose::secret("WIFI_PASSWORD");
if (!*password) return false;   // not sent yet: the log says so, once; begin() is tried again
```

- A name is a capital letter, then capitals, digits and `_`, 15 at most. A firmware reads
  8 at most, each up to 2048 bytes of text. Read one where it is needed (in `begin()`),
  by its name written out, so that the script and the app find it.
- Ask the user for one with the app's `ask_secret` tool, when the firmware first needs it,
  saying what it is in a few words they know it by ("The password of the Wi-Fi the
  speaker joins"). They paste it in a box of its own in the conversation; the app keeps
  it encrypted on their computer, and you never see it, only that it was kept. Ask only
  for one not kept yet: the `secrets` tool lists those that are, and those the code reads
  that none is kept for. One is kept for every board of the firmware, or, with `port`,
  for the board plugged in there alone (a key of that device's own), which is sent to it
  in place of the firmware's.
- Send them to the board with the `send_secrets` tool right after each `flash` (it says
  which the code reads), and whenever one is kept or changed. Only what changed is written;
  only those the user removed in the app are taken off the board; and the board restarts
  to read them, so wait for it before you `monitor`. They stay on the board across
  restarts and reflashes, apart from its settings. The app sends them only to a board
  plugged in over USB that says it runs this firmware (built on the library of 1.3.0 or
  later): to any other, it sends nothing and says why.
- Where the user gives one in a message all the same, write it nowhere: ask for it with
  `ask_secret`, and say why.
- A secret's value is never yours to see. Never write code that prints, logs or shows
  one, or sends it anywhere but where it is for (the Wi-Fi password to the Wi-Fi, a key
  to its own service, over TLS): say only whether it is there, or how long it is. The
  library puts `[secret]` in a log line in place of one, and the Test card does the same,
  but a `Serial.print` of one is said as it is: `check` finds one read straight into a
  print. So is what the chip's own debug log says (the Wi-Fi's, an HTTP client's): keep
  `CORE_DEBUG_LEVEL` at 2 or below in a firmware that reads secrets (`check` finds one
  turned up). Never read one any other way: not off the board's flash (`esptool read_flash`),
  the app's secrets file, the system's keychain or keyring, or the clipboard.
- A board keeps its secrets in its flash, unencrypted: anyone with the board in hand can
  read them, unless its flash is encrypted. Say so where the user asks how safe they are,
  and never turn on flash encryption or secure boot unasked: they burn the chip's eFuses,
  which cannot be undone.
- A firmware that kept them in an `include/secrets.h` before: read each with
  `enclose::secret` instead, ask the user for them, and take `secrets.h` away (`check`
  finds it).
- On a chip with nowhere to keep settings, every secret is `""`, and the log says so.

## Tests for the board

Beside a board that is plugged in, the project map has a Test card wherever its firmware
has tests for the board: the tests down one side, each run with a play button, and what
the run says in a square beside them, a line at a time. It is how the user tries the
board as it is built (the encoder turned, a tone played on the speaker, the LED
cycled), without a terminal or a command. They can put what a run said with their next
message, which comes to you in a `<bench>` block (your instructions say how it reads).

They are part of the firmware, not an extra: a firmware is not done until each thing it
drives on the board has its test. Write them as you go:

- **A new firmware**: with each input, output and connection the code drives (a button,
  the encoder, the LED, the speaker, the display, Wi-Fi joined, the server reached), in
  the turn that adds it.
- **A ported firmware**: for what it did, at the end of stage 2, once it does on the
  board what the original did.
- **When the user asks** ("add a test for the LED", "make me a test for the speaker").
- **A change** to what a test tries (a pin, a command, what the board says) changes
  the test with it. A test that has stopped meaning anything (the LED is gone) is
  removed.

**Watch** is always first on the card, and the app's own: what the board says, as it
says it. Never write one called watch.

### A test's file

A file each, in `bench/`, which is no part of the code (a release does not keep it, and
changing it makes no draft). The file's name is its id, in lower case, figures and
hyphens; the card lists them in the order of the names, 24 at most.

```
firmware/main/bench/led.json
{
  "name": "Cycle the LED",
  "about": "Red, green, then blue, a second each.",
  "send": ["led cycle"],
  "until": "led: done",
  "seconds": 10
}
```

- **name**: what the card lists it as, and all it shows there: two or three plain words
  that say what it tries, in the user's words, 24 characters at most ("Play the tone",
  "Turn the dial", "Rejoin Wi-Fi"; not "Show the speaker's network status"). **about**:
  what it does and what to look or listen for, a plain line, 200 at most ("Plays a
  second of 440 Hz: you should hear it from the speaker"). It is shown where the
  pointer is on the name, and as the first line of the run, as it begins.
- **A test that talks to the board**: `send`, the lines written to it as the run begins,
  each a command (see below); `until`, words in a line of the board's that end the run,
  done; and `seconds`, how long it is given (10 where it says nothing, 600 at most).
  Without `until`, it runs that long and is done. With it, the run says the board did
  not answer in time. `until` is matched in each line as the log writes it, so
  `[I] led: done` is ended by `led: done`.
- **A test that waits for the user**: send nothing, and wait. "Press the button", with
  `until: "button: pressed"` and 30 seconds; "Turn the dial", with `until: "volume"`.
  Say in `about` what they are to do.
- **A test that runs a script on this computer**, for what the board cannot do alone:
  audio sent to the speaker over Wi-Fi, a request to its web server, a reading checked
  against a sum. `run` is the command and its words, run from `bench/`, so that a path
  in it is from there (`tone.py`, `./play.sh`, `tools/send.py`):
  `["{python}", "tone.py", "--seconds", "3"]`. `{python}` is PlatformIO's own Python,
  which has pyserial and the standard library and nothing else; `{port}` is the board's
  port, also in `ENCLOSE_PORT`.
  - What it runs is kept in `bench/`: the script, and what it uses (its helpers, a sound
    to send), in folders of `bench/` where there are many. Never a word of `run` that
    goes outside it (`../tone.py`): the app and `bench` refuse it.
  - What it prints is shown, a line at a time, beside what the board says: print plain
    lines a person can read ("sent 1.0 s of 440 Hz to 192.168.1.40"), never progress
    bars or colours.
  - It ends with 0 where it worked and anything else where it did not, which the run
    says. It is given 60 seconds, unless `seconds` says otherwise, and is stopped then.
  - What the board says is shown beside it. Where the script talks to the board on the
    port itself, say `"watch": false`, or the two get in each other's way: the script
    then prints what the board said that matters.
  - Where it needs the board's address on the network, have the firmware say it in the
    log when it joins, and a command answer it, and read it on the port (`"watch":
    false`), rather than having the user type it.
  - The user is asked before it first runs, and again whenever anything in `bench/`
    changes: it is code you wrote, run on their computer.

The board is read at the firmware's `monitor_speed` (115200 where it has none).

### Commands on the board

A test has the board do something with a command, a line on the serial port. Where the
firmware already answers lines of its own on the port (a menu: `t` for a tone, `h` for
help), a test sends those, and nothing is added. Otherwise register each with Enclose's
library, in `setup()`:

```cpp
enclose::command("led", led, "led cycle: red, green, then blue");

static void led(const char* args) {
  if (strcmp(args, "cycle") == 0) ring.cycle();  // begun here, done by the module
  else ENCLOSE_WARN("led", "say led cycle");
}
```

- The function gets the rest of the line after the command's name. It returns at once,
  as a tick does: it begins what takes a while (a module's state), and the module says
  in the log when it is done, in the words the test waits for (`ENCLOSE_INFO("led",
  "done")` is `[I] led: done`). It never blocks, nor waits in a loop.
- Keep the commands to what the tests need the board to do and say. `help` lists them,
  with what each does. A line that names none is answered with a warning that says so.
- A firmware that reads the serial port itself (built with `-DENCLOSE_ANSWERS=0`) gives
  each byte to `enclose::heard()`, and commands still work.
- Say what each thing on the board does in the log, as it happens (`[I] button:
  pressed`, `[I] wifi: joined home, 192.168.1.40`): it is what a test waits for, and what
  Watch shows the user.

### Trying them

`bench main` lists the tests and says what is wrong with any file, as the app reads it.
Mend what it says. Then, with the firmware that answers the commands written to the
board, `bench main run led --port <p>` runs one as the card does and shows what came of
it: try each new test so. The card shows a test as soon as its file is there, whatever
the board runs: where the board has not been written with the firmware a test needs,
say so in the reply ("Flash, then try it from the Test card"). Say in a line which tests
there are now.

## Bringing a firmware in, and porting it

When the user has firmware already (a sketch, a PlatformIO project, ESP-IDF, Zephyr, the
Pico SDK, STM32Cube), port the whole of it, in four stages. Never skip one.

1. **Bring it in as it was.** Run `import <folder> main`. It copies the firmware into
   `firmware/main/original/` as it is, and says what kind it is. Never edit `original/`:
   it is what everything after is compared with. Where it can be built, build it as it
   was, and keep what it said on the serial port as the reference.
2. **Port it into the Enclose pattern, doing the same.** Make it a PlatformIO project in
   `firmware/main/`, laid out as the pattern has it: `platformio.ini` pinned, the logic
   taken out into `lib/`, a module in `src/` for each job, `main.cpp` making them and
   running them, the pins from the board, numbers named in `config.h`, the log through
   Enclose's, and every file of it formatted to Enclose's style with `format`: none of
   the original's own layout, naming or formatting is kept. Before moving any logic,
   write tests that pin down what it does now: its outputs, its messages and its timing
   where that matters. This stage is done when the port builds, its tests pass, `check`
   passes (the pattern kept, the code formatted), and it does on the board what the
   original did (the monitor's output compared). Change nothing it does yet: a `delay()`
   the original waited with becomes a state that waits as long. Write its tests for the
   board, one for each thing it drives (see Tests for the board), using the commands it
   answers already where it has any. Release it then, as 0.0.1, whatever version it
   called itself before: it is Enclose's now, and begins here.
3. **Make it the best version of itself, one change at a time,** each with its own line
   in the changelog, in this order:
   1. bugs: overruns, races with interrupts, overflows, unchecked returns
   2. robustness: a watchdog, no blocking in the loop, recovery from brown-outs and
      from Wi-Fi or a sensor failing
   3. dependencies: updated and pinned, known security holes closed
   4. anything else the pattern would have, that stage 2 left as it was

   Ask the user before any change they would notice: timing, a protocol, how a pin is
   used, how much power it draws. These are the draft after 0.0.1: release them together
   as the next version once they are done and work.
4. **Check it against the board.** Compare what the firmware uses with what the board
   gives (`pins`, and the board's file). Each problem is a flag.

End with three lines and no more. Put the details in the changelog.

```
Ported: does what it did before, in the Enclose pattern, with 5 tests for the board ✓ (v0.0.1)
Fixed: 7 issues (3 bugs, 4 robustness) (v0.1.0)
Needs you: 2 board changes
```

## Flags

A flag is a change the board needs, raised for the user to decide. Never change the board
for the firmware's sake without being asked. Raise a flag, and get round the problem in
firmware meanwhile where that can be done. The user reads a flag as a card, in a glance,
so the script keeps it short and refuses one that is not:

```
node "<kit>/firmware.mjs" flag main add \
  --title "Move the LED off GPIO12" \
  --why "That pin picks the boot mode: the board may not start." \
  --severity breaks \
  --board "move 1 trace" \
  --pin GPIO12 \
  --detail "The status LED is wired to GPIO12 (R7 to D2). The chip reads that pin as it starts to choose its flash voltage, and the LED pulls it the wrong way, so some boards will not boot. Moving the LED to GPIO21 is one trace on the board. Until then the firmware leaves the LED off."
```

- **title:** what to do, 6 words and 48 characters at most.
- **why:** what goes wrong, one line, 100 characters at most.
- **severity:** `breaks` (it will not work), `risky` (it may not: in the cold, on a long
  cable, one board in ten) or `nice` (it would be better).
- **board:** the change on the board, in a few words, 40 characters at most ("2
  resistors, 4.7k", "move 1 trace").
- **firmware:** the way round it in firmware, in a few words, 40 characters at most,
  where there is one ("internal pull-ups for now"). Leave it out where there is none.
- **detail:** what the user reads when they come back to it days later and ask what it
  was about, with no conversation to go on: a few sentences, 600 characters at most, in
  plain words. What you found and where (the part, the pin, the net, by the names on
  the board), what happens if it is left, and what each way would take. Always give it.

What to look for:

- a strapping or boot pin driven by something
- the reset or programming pin used for something else
- I2C with no pull-ups
- a pin that can only read, used to drive
- 5 V into a 3.3 V pin
- an ADC2 pin read while Wi-Fi is on (ESP32)
- a crystal's pins used for something else
- a pin the firmware needs that the board does not wire

The user decides each one: change the board, use the firmware fix, or leave it. Run
`flag main list` whenever you begin work on the firmware, and carry out what was decided:

- **Change the board:** change it as `pcb.md` says, build it, and move its revision on
  (A to B) in the board's own small file, `pcb/<board>.board.json`: `"revision": "B"`.
  The firmware takes it from there; `firmware.json` has it only for a board whose file
  says none. Then build the firmware, which takes the new pins, and mark
  the flag done (`flag main done <id>`).
- **Firmware fix:** make it, test it, and mark the flag done.
- **Leave it:** nothing more.

Never decide a flag yourself (`decide` is for the user's own word, when they give it to
you in the conversation).

The user may ask what a flag is about (the project map's "board change to decide" asks
it for them), often days after it was raised and in a new conversation. Run `flag main
list`, read its detail, and look again at what it names (the board's file, the pins, the
code) to check it still stands. Then explain it as the detail does, in plain words: what
is wrong, what happens if it is left, and what each choice would take. Ask which they
want, and decide it only once they say.

## Versions and releases

The version is by [Semantic Versioning](https://semver.org):

- **MAJOR:** a change to what the firmware promises, so that what talks to it, or the
  board it runs on, has to change too. A protocol changed, a setting's meaning changed,
  a board revision dropped.
- **MINOR:** something new, with nothing that worked before broken.
- **PATCH:** a fix, with nothing new.

A firmware always has a version. Its first release is 0.0.1, made as soon as it builds,
its tests pass and `check` passes, without being asked; a ported firmware's is 0.0.1 too,
once it does what it did, whatever it called itself before. It stays 0.y.z while it is
being made, and is 1.0.0 once it does the whole job. Where the user names a version
("call it 1.0.0"), release that: the number is theirs to choose, so long as it is after
the last.

Between releases, every build is called for the release it leads to and what it was built
from (`1.2.1-dev+3f2a9c1b`). A build of exactly what was released is called by that
release. The version is stamped into the binary (`ENCLOSE_FIRMWARE_VERSION`), with the
board revision and a hash of its source.

As you work, write each change under `## [Unreleased]` in `CHANGELOG.md`, under Added,
Changed, Fixed or Removed, in a line the user would understand ("Fixed: the button no
longer misses quick presses").

Release when a change worth a version is done and works on the board: something new the
firmware does, a port brought to doing what the original did, a fix that matters, a new
board revision it runs on. Not for each step of getting there: what is iterated on stays
under Unreleased until it is done. The user may also ask for one. Release with
`release main 1.2.0`, with `--compatible A,B` where it runs on more than one board
revision, and say the new version in the reply in one line. It refuses until:

- every platform and library is pinned
- the tests have passed on the source as it is now
- the changelog says what changed
- `check` has passed on the source as it is now: the pattern kept, the code formatted
- the user has decided every flag that breaks the board

It then builds with the version stamped in, and writes `releases/1.2.0/`:

- the files to write to a board (`.bin`, `.hex`, `.uf2`, as the chip has them), which
  `flash --release` writes as they are
- `source/`: the code it was built from, its tests and its changelog, which `discard`
  puts back (never an `include/secrets.h` of the user's own, from before Secrets)
- the `.elf`, with its symbols, kept to read a crash by later
- the `.map`
- `SHA256SUMS`
- `sbom.cdx.json`: CycloneDX, every package and library at its version
- `manifest.json`: the version, the source hash, the board revisions it runs on, the
  toolchain, the sizes, and the `SOURCE_DATE_EPOCH` it was built with, to build it the
  same again

It also moves Unreleased in the changelog under the version, and sets the version in
`firmware.json`. The app tags the release in the project's history
(`firmware/main/v1.2.0`) when it commits the turn. Never edit a release, or make one by
hand.

### Drafts

What is changed after a release is the firmware's draft: the next version in the making.
The user sees it on the project map as a card of its own, "1.2.1 draft", beside the
release's card, each with its own Flash, and the release before it stays as it was kept. `status` says whether there is one.

- The draft is called for the version a patch on (1.2.1, after 1.2.0) until it is
  released, and may be released as any version after the last: 1.3.0, 2.0.0.
- Both can be written to a board at any time: the draft with `flash`, a release with
  `flash --release`. So the user can try a draft on the board, and go back to the release.
- A draft ends in one of two ways. It is released, when it is done and works. Or it is
  given up: `discard main` puts the code, the tests and the changelog back as the last
  release has them, and keeps the draft in `build/discarded/` until the next one is given
  up. An `include/secrets.h` of the user's own is left as it is.
- Give a draft up only where the user asks for it, as your instructions say: never to get
  out of a difficulty yourself. Say in the reply which version the code is again.
- A firmware never released has only a draft, of 0.0.1, and nothing to go back to.
