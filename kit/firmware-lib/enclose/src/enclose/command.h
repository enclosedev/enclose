// What the board does when it is told to on its serial port: a command by its first
// word, and the rest of the line given to it. It is how a firmware's tests on the
// project map's Test card (bench/, see kit/firmware.md) have the board do something
// and say what came of it, in the log:
//
//   enclose::command("led", led, "led cycle: red, green, then blue");
//   ...
//   static void led(const char* args) {
//     if (strcmp(args, "cycle") == 0) ring.cycle();   // begun here, done by its module
//     else ENCLOSE_WARN("led", "say led cycle");
//   }
//
//   > led cycle
//   [I] led: red
//   [I] led: done
//
// A command returns at once, as a tick does: what takes a while is begun by it and done
// by the module, which says in the log when it is done. "help" says the commands there
// are. The loop reads the port for them (see loop.h); a firmware built with
// -DENCLOSE_ANSWERS=0 gives each byte it reads to heard() (see start.h).
#pragma once

#include <stddef.h>

namespace enclose {

/** What a command runs: the rest of its line, after its name and the spaces after that. */
using Command = void (*)(const char* args);

/** How many commands a firmware may have, and how long a line to one may be. */
constexpr size_t kMostCommands = 16;
constexpr size_t kLongestCommandLine = 96;

/**
 * A command the board answers to, by its name (one word, kept as given: a string that
 * lasts, as a literal does), with what it does, which "help" says. False where there is
 * no room for another, or the name is taken.
 */
bool command(const char* name, Command run, const char* about = nullptr);

/** A whole line read from the serial port: run, where it names a command. */
void ran(const char* line);

}  // namespace enclose
