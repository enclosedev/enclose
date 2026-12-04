// On this computer, where the tests run: the clock is the test's to set, and what the
// library did (the log, the watchdog, what was kept) can be read back.
//
//   enclose::host::reset();
//   enclose::host::advance(1000);
//   TEST_ASSERT_EQUAL_STRING("[I] talk: sent", enclose::host::lastLine());
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "enclose/clock.h"

namespace enclose {
namespace host {

/** Everything back as at start: the clock at 0, no log, nothing kept, no watchdog, no secrets. */
void reset();
void setMillis(Millis now);
void advance(Millis by);
/** What comes in on the serial port, as if it were typed there. */
void type(const char* text);
/** The last line of the log, and how many there have been. */
const char* lastLine();
size_t lines();
/** Whether this line was written, since reset(). */
bool wrote(const char* line);
/** How often the watchdog was fed, and with what timeout it was begun (0: never). */
uint32_t feeds();
Millis watchdogTimeout();
/** Whether the firmware restarted the chip, and the secret kept under a name (null: none). */
bool restarted();
const char* kept(const char* name);

}  // namespace host
}  // namespace enclose
