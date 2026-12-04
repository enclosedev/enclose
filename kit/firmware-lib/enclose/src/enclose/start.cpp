#include "enclose/start.h"

#include <string.h>

#include "enclose/command.h"
#include "enclose/log.h"
#include "enclose/platform.h"

#if defined(__has_include)
#if __has_include("enclose/version.h")
#include "enclose/version.h"
#endif
#endif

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

namespace enclose {

void start(uint32_t baud) {
  platform::begin(baud);
  ENCLOSE_INFO("enclose", "%s %s, board revision %s, source %s", ENCLOSE_FIRMWARE_NAME,
               ENCLOSE_FIRMWARE_VERSION, ENCLOSE_BOARD_REVISION, ENCLOSE_SOURCE_HASH);
  const char* why = platform::resetReason();
  if (why) {
    const bool worrying = strcmp(why, "power on") != 0 && strcmp(why, "the reset pin") != 0 &&
                          strcmp(why, "a restart by the firmware") != 0;
    if (worrying)
      ENCLOSE_WARN("enclose", "started after %s", why);
    else
      ENCLOSE_INFO("enclose", "started after %s", why);
  }
  if (!platform::hasWatchdog()) ENCLOSE_WARN("enclose", "no watchdog on this chip yet");
  if (!platform::hasSettings()) ENCLOSE_WARN("enclose", "settings are not kept on this chip yet");
}

void hello() {
  // (written whatever the log's level is: it is not of the log)
  static const char said[] = "enclose! " ENCLOSE_FIRMWARE_NAME " " ENCLOSE_FIRMWARE_VERSION
                             " " ENCLOSE_BOARD_REVISION " " ENCLOSE_SOURCE_HASH;
  platform::write(said);
}

const char* firmwareName() {
  return ENCLOSE_FIRMWARE_NAME;
}

void heard(char byte) {
  // a whole line, for a command (see command.h): one too long for any is let go
  static char line[kLongestCommandLine + 1];
  static size_t length = 0;
  static bool tooLong = false;
  if (byte == '\n' || byte == '\r') {
    line[length] = '\0';
    if (!tooLong) ran(line);
    // (what it held may have been a piece of a secret on its way to be kept)
    memset(line, 0, sizeof line);
    length = 0;
    tooLong = false;
  } else if (length < kLongestCommandLine) {
    line[length++] = byte;
  } else {
    tooLong = true;
  }
  // and what the board runs, answered as soon as it is asked, in a line or not
  static const char asked[] = "enclose?";
  static uint8_t matched = 0;
  if (byte != asked[matched]) matched = 0;
  if (byte != asked[matched]) return;
  if (asked[++matched] != '\0') return;
  matched = 0;
  hello();
}

void listen() {
#if ENCLOSE_ANSWERS
  // (a few at a time: what comes in fast is not to keep the modules waiting)
  for (uint8_t taken = 0; taken < 32; ++taken) {
    const int byte = platform::read();
    if (byte < 0) return;
    heard(static_cast<char>(byte));
  }
#endif
}

}  // namespace enclose
