// What the library asks of the chip: the clock, the serial port, the watchdog, where
// settings are kept. Written for the Arduino framework (ESP32 and AVR in full; other
// chips without the watchdog and settings, which the log says at start-up) and for this
// computer, where the tests run. With another framework (ESP-IDF, Zephyr, the Pico SDK),
// the firmware writes these in src/platform.cpp.
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "enclose/clock.h"

// Whether the loop listens on the serial port, to say what the board runs when asked
// (see start.h): it does where the library has the port (the Arduino framework, and this
// computer). With another framework, write platform::read() and build with
// -DENCLOSE_ANSWERS=1.
#ifndef ENCLOSE_ANSWERS
#if defined(ARDUINO) || \
    (!defined(ESP_PLATFORM) && (defined(__unix__) || defined(__APPLE__) || defined(_WIN32)))
#define ENCLOSE_ANSWERS 1
#else
#define ENCLOSE_ANSWERS 0
#endif
#endif

namespace enclose {
namespace platform {

/** The time since the chip started. */
Millis millis();
/** The serial port the log is written to, at this speed. */
void begin(uint32_t baud);
/** A line of the log, without its line end. */
void write(const char* line);
/** The next byte that came in on the serial port: -1 where there is none. */
int read();
/** Restart the chip unless fed within `timeout`. */
void watchdogBegin(Millis timeout);
void watchdogFeed();
/** Whether this chip has a watchdog the library starts, and somewhere to keep settings. */
bool hasWatchdog();
bool hasSettings();
/** What was kept under `key`, exactly `size` bytes of it: false where there is none. */
bool load(const char* key, void* data, size_t size);
bool save(const char* key, const void* data, size_t size);
/**
 * A secret kept under `name` (see secret.h), apart from the settings: its length, -1
 * where there is none; read into `into` too, with its end, where it has room for both.
 * With another framework these may be left out: the board then keeps no secrets.
 */
int secretLoad(const char* name, char* into, size_t room);
bool secretSave(const char* name, const char* value);
bool secretErase(const char* name);
/** Why the chip last started (the watchdog, a brown-out), where it says: null where not. */
const char* resetReason();
/** Start the chip again. */
void restart();

}  // namespace platform
}  // namespace enclose
