#include "enclose/log.h"

#include <stdarg.h>
#include <stdio.h>

#include "enclose/platform.h"
#include "enclose/secret.h"

namespace enclose {

void log(Level level, const char* tag, const char* format, ...) {
  static const char kLetters[] = {'E', 'W', 'I', 'D'};
  char line[192];
  const int head = snprintf(line, sizeof line,
                            "[%c] %s: ", kLetters[static_cast<unsigned char>(level) & 3], tag);
  if (head < 0) return;
  const size_t at =
      static_cast<size_t>(head) < sizeof line ? static_cast<size_t>(head) : sizeof line - 1;
  va_list args;
  va_start(args, format);
  vsnprintf(line + at, sizeof line - at, format, args);
  va_end(args);
  // (a secret the code put in the log by mistake is not said there: see secret.h)
  detail::redact(line, sizeof line);
  platform::write(line);
}

}  // namespace enclose
