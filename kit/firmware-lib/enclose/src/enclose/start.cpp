#include "enclose/start.h"

#include <string.h>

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

}  // namespace enclose
