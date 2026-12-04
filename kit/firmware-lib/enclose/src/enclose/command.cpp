#include "enclose/command.h"

#include <string.h>

#include "enclose/log.h"
#include "enclose/secret.h"

namespace enclose {

namespace {

struct Known {
  const char* name;
  Command run;
  const char* about;
};

Known known[kMostCommands];
size_t count = 0;

bool space(char c) {
  return c == ' ' || c == '\t';
}

}  // namespace

bool command(const char* name, Command run, const char* about) {
  if (!name || !*name || !run || count >= kMostCommands) return false;
  for (size_t i = 0; i < count; ++i)
    if (strcmp(known[i].name, name) == 0) return false;
  known[count++] = Known{name, run, about};
  return true;
}

void ran(const char* line) {
  while (space(*line)) ++line;
  if (!*line) return;
  size_t length = 0;
  while (line[length] && !space(line[length])) ++length;
  const char* args = line + length;
  while (space(*args)) ++args;
  // (the app sending a secret: see secret.h)
  if (length == 14 && strncmp(line, "enclose-secret", 14) == 0) return secretLine(args);
  // (asked what it runs: answered as the line came in, in start.cpp)
  if (length == 8 && strncmp(line, "enclose?", 8) == 0) return;
  for (size_t i = 0; i < count; ++i)
    if (strlen(known[i].name) == length && strncmp(known[i].name, line, length) == 0) {
      known[i].run(args);
      return;
    }
  if (length == 4 && strncmp(line, "help", 4) == 0) {
    if (count == 0) ENCLOSE_INFO("enclose", "no commands");
    for (size_t i = 0; i < count; ++i)
      ENCLOSE_INFO("enclose", "%s%s%s", known[i].name, known[i].about ? ": " : "",
                   known[i].about ? known[i].about : "");
    return;
  }
  // (said only where the firmware has commands: one with none has nothing to be told of)
  if (count > 0)
    ENCLOSE_WARN("enclose", "no command %.*s: help says those there are", static_cast<int>(length),
                 line);
}

}  // namespace enclose
