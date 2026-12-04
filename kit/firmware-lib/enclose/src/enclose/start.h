// The first thing setup() does: the serial port, and the log's first lines, saying what
// the board runs and why it started:
//
//   [I] enclose: talk-speaker 1.2.1-dev+3f2a9c1b, board revision A, source 3f2a9c1b6d0e4a7f
//   [W] enclose: started after the watchdog
//
// And what a board says of itself when it is asked, on the same port: to "enclose?" it
// answers with a line of what it runs, the firmware, its version, the board revision and
// the source, which is how the app knows a board that is plugged in:
//
//   enclose! talk-speaker 1.2.1-dev+3f2a9c1b A 3f2a9c1b6d0e4a7f
//
// The loop listens for it (see loop.h). A firmware that reads the serial port itself is
// built with -DENCLOSE_ANSWERS=0 and gives each byte it reads to heard().
#pragma once

#include <stdint.h>

namespace enclose {

void start(uint32_t baud = 115200);

/** Say what the board runs, in the line the app reads. */
void hello();
/** What the firmware is called (talk-speaker), as it was built. */
const char* firmwareName();
/**
 * A byte read from the serial port: answers with hello() at the end of "enclose?", and
 * runs a command at the end of a line that names one (see command.h).
 */
void heard(char byte);
/** Read what has come in on the serial port, a little of it at a time, and answer. */
void listen();

}  // namespace enclose
