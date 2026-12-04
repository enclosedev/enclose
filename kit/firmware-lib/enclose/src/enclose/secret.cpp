#include "enclose/secret.h"

#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "enclose/log.h"
#include "enclose/platform.h"
#include "enclose/start.h"

namespace enclose {

// (a firmware on another framework, that writes the platform itself, keeps no secrets
// until it writes these too)
namespace platform {
__attribute__((weak)) int secretLoad(const char*, char*, size_t) {
  return -1;
}
__attribute__((weak)) bool secretSave(const char*, const char*) {
  return false;
}
__attribute__((weak)) bool secretErase(const char*) {
  return false;
}
}  // namespace platform

namespace detail {

bool secretName(const char* name, size_t length) {
  if (length == 0 || length > kLongestSecretName) return false;
  if (name[0] < 'A' || name[0] > 'Z') return false;
  for (size_t i = 1; i < length; ++i) {
    const char c = name[i];
    if (!((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_')) return false;
  }
  return true;
}

}  // namespace detail

namespace {

// The names kept, a space between each, under a key no name can be (names are capitals).
constexpr char kIndex[] = "names";
constexpr size_t kIndexRoom = (kLongestSecretName + 1) * (kMostSecrets > 0 ? kMostSecrets : 1) + 1;

struct Read {
  char name[kLongestSecretName + 1];
  char* value;  // null: there was none, which the log said
};
Read reads[kMostSecrets > 0 ? kMostSecrets : 1];
size_t readCount = 0;
bool saidNoRoom = false;
bool saidBadName = false;

char pendingName[kLongestSecretName + 1] = "";
char* pending = nullptr;
size_t pendingLength = 0;
bool changed = false;

bool keeps() {
  return kMostSecrets > 0 && platform::hasSettings();
}

/** A secret's bytes zeroed before they are let go. */
void wipe(char* value, size_t length) {
  if (!value) return;
  volatile char* each = value;
  for (size_t i = 0; i < length; ++i) each[i] = 0;
  free(value);
}

/** A value, read whole: null where there is none. Freed with wipe(). */
char* loaded(const char* name) {
  const int size = platform::secretLoad(name, nullptr, 0);
  if (size < 0) return nullptr;
  char* value = static_cast<char*>(malloc(static_cast<size_t>(size) + 1));
  if (!value) return nullptr;
  if (platform::secretLoad(name, value, static_cast<size_t>(size) + 1) != size) {
    wipe(value, static_cast<size_t>(size) + 1);
    return nullptr;
  }
  return value;
}

void forgetPending() {
  wipe(pending, pendingLength);
  pending = nullptr;
  pendingLength = 0;
  pendingName[0] = '\0';
}

void reply(const char* format, ...) __attribute__((format(printf, 1, 2)));
void reply(const char* format, ...) {
  char line[80] = "enclose-secret ";
  va_list args;
  va_start(args, format);
  vsnprintf(line + 15, sizeof line - 15, format, args);
  va_end(args);
  platform::write(line);
}

/** The next word of a line, and how long it is; `line` moved past it and its spaces. */
const char* word(const char*& line, size_t& length) {
  while (*line == ' ' || *line == '\t') ++line;
  const char* begun = line;
  while (*line && *line != ' ' && *line != '\t') ++line;
  length = static_cast<size_t>(line - begun);
  while (*line == ' ' || *line == '\t') ++line;
  return begun;
}

bool is(const char* word, size_t length, const char* name) {
  return strlen(name) == length && strncmp(word, name, length) == 0;
}

void readIndex(char* into) {
  // (one too long for the room is not read into it at all: none is kept, as for no index)
  const int size = platform::secretLoad(kIndex, into, kIndexRoom);
  if (size < 0 || static_cast<size_t>(size) >= kIndexRoom) into[0] = '\0';
}

/** Whether a name is in the index, and how many names there are. */
bool indexed(const char* index, const char* name, size_t* count) {
  bool found = false;
  size_t names = 0;
  const char* at = index;
  for (;;) {
    size_t length;
    const char* each = word(at, length);
    if (length == 0) break;
    ++names;
    if (is(each, length, name)) found = true;
  }
  if (count) *count = names;
  return found;
}

/** The index with a name put in, or taken out. */
bool reindex(const char* name, bool in) {
  char index[kIndexRoom];
  readIndex(index);
  char next[kIndexRoom] = "";
  size_t used = 0;
  const char* at = index;
  for (;;) {
    size_t length;
    const char* each = word(at, length);
    if (length == 0) break;
    if (is(each, length, name)) continue;
    if (used + length + 2 > sizeof next) return false;
    if (used) next[used++] = ' ';
    memcpy(next + used, each, length);
    used += length;
    next[used] = '\0';
  }
  if (in) {
    const size_t length = strlen(name);
    if (used + length + 2 > sizeof next) return false;
    if (used) next[used++] = ' ';
    memcpy(next + used, name, length + 1);
    used += length;
  }
  return used ? platform::secretSave(kIndex, next) : platform::secretErase(kIndex);
}

int hexDigit(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

void list() {
  char index[kIndexRoom];
  readIndex(index);
  size_t count = 0;
  const char* at = index;
  for (;;) {
    size_t length;
    const char* each = word(at, length);
    if (length == 0) break;
    char name[kLongestSecretName + 1];
    if (length > kLongestSecretName) continue;
    memcpy(name, each, length);
    name[length] = '\0';
    // (only whether there is one: its value is never read for it)
    if (platform::secretLoad(name, nullptr, 0) < 0) continue;
    reply("has %s", name);
    ++count;
  }
  // (and the firmware it is, which the app checks before it sends a thing)
  reply("listed %u %s", static_cast<unsigned>(count), firmwareName());
}

void add(const char* hex, size_t length) {
  if (!pendingName[0]) return reply("no set a name first");
  if (length == 0 || length % 2 != 0 || length > 64)
    return reply("no add takes 1 to 32 bytes, in hex");
  const size_t bytes = length / 2;
  if (pendingLength + bytes > kLongestSecret) {
    forgetPending();
    return reply("no a secret is %u bytes at most", static_cast<unsigned>(kLongestSecret));
  }
  char* grown = static_cast<char*>(malloc(pendingLength + bytes + 1));
  if (!grown) {
    forgetPending();
    return reply("no memory for it");
  }
  if (pending) memcpy(grown, pending, pendingLength);
  for (size_t i = 0; i < bytes; ++i) {
    const int high = hexDigit(hex[i * 2]);
    const int low = hexDigit(hex[i * 2 + 1]);
    const char byte = static_cast<char>((high << 4) | low);
    if (high < 0 || low < 0 || byte == '\0') {
      wipe(grown, pendingLength + i);
      forgetPending();
      return reply(high < 0 || low < 0 ? "no that is not hex" : "no a secret holds no 0 byte");
    }
    grown[pendingLength + i] = byte;
  }
  grown[pendingLength + bytes] = '\0';
  wipe(pending, pendingLength);
  pending = grown;
  pendingLength += bytes;
  reply("ok");
}

void keep() {
  if (!pendingName[0]) return reply("no set a name first");
  if (pendingLength == 0) {
    forgetPending();
    return reply("no nothing to keep: erase takes a secret away");
  }
  char* was = loaded(pendingName);
  const bool same = was && strcmp(was, pending) == 0;
  if (was) wipe(was, strlen(was));
  if (same) {
    forgetPending();
    return reply("ok");
  }
  char index[kIndexRoom];
  readIndex(index);
  size_t count = 0;
  if (!indexed(index, pendingName, &count) && count >= kMostSecrets) {
    forgetPending();
    return reply("no a board keeps %u secrets at most", static_cast<unsigned>(kMostSecrets));
  }
  const bool kept = platform::secretSave(pendingName, pending) && reindex(pendingName, true);
  forgetPending();
  if (!kept) return reply("no it could not be kept");
  changed = true;
  reply("ok");
}

void erase(const char* name) {
  if (platform::secretLoad(name, nullptr, 0) >= 0) {
    if (!platform::secretErase(name)) return reply("no it could not be erased");
    changed = true;
  }
  reindex(name, false);
  reply("ok");
}

}  // namespace

const char* secret(const char* name) {
  if (!name) return "";
  const size_t length = strlen(name);
  if (!detail::secretName(name, length)) {
    if (!saidBadName)
      ENCLOSE_WARN("enclose",
                   "a secret's name is a capital, then capitals, digits and _, 15 at most: not %s",
                   name);
    saidBadName = true;
    return "";
  }
  for (size_t i = 0; i < readCount; ++i)
    if (strcmp(reads[i].name, name) == 0) return reads[i].value ? reads[i].value : "";
  if (!keeps() || readCount >= kMostSecrets) {
    if (!saidNoRoom) {
      if (!keeps())
        ENCLOSE_WARN("enclose", "secrets are not kept on this chip yet");
      else
        ENCLOSE_WARN("enclose", "a firmware reads %u secrets at most",
                     static_cast<unsigned>(kMostSecrets));
    }
    saidNoRoom = true;
    return "";
  }
  Read& read = reads[readCount++];
  memcpy(read.name, name, length + 1);
  read.value = loaded(name);
  if (!read.value)
    ENCLOSE_WARN("enclose", "no secret %s yet: the app sends it after a flash, once it is given",
                 name);
  return read.value ? read.value : "";
}

void secretLine(const char* line) {
  size_t length;
  const char* verb = word(line, length);
  if (!keeps()) return reply("no secrets are not kept on this chip yet");
  if (is(verb, length, "list")) return list();
  if (is(verb, length, "add")) {
    const char* hex = word(line, length);
    return add(hex, length);
  }
  if (is(verb, length, "keep")) return keep();
  if (is(verb, length, "done")) {
    if (!changed) return reply("unchanged");
    reply("restarting");
    changed = false;
    platform::restart();
    return;
  }
  const bool set = is(verb, length, "set");
  if (set || is(verb, length, "erase")) {
    const char* given = word(line, length);
    if (!detail::secretName(given, length) || *line)
      return reply("no a name is a capital, then capitals, digits and _, 15 at most");
    char name[kLongestSecretName + 1];
    memcpy(name, given, length);
    name[length] = '\0';
    if (!set) return erase(name);
    forgetPending();
    memcpy(pendingName, name, length + 1);
    return reply("ok");
  }
  reply("no say list, set, add, keep, erase or done");
}

namespace detail {

/** Every `piece` (of `length` bytes) of a line put out of it, as redact() does. */
static void redactPiece(char* line, size_t size, const char* piece, size_t length) {
  static const char kSaid[] = "[secret]";
  const size_t said = sizeof kSaid - 1;
  for (size_t at = 0; line[at];) {
    // the whole of it, or what of it there is room for at the line's end, cut short
    const size_t rest = strlen(line + at);
    const size_t match = rest < length ? rest : length;
    if (match >= 4 && strncmp(line + at, piece, match) == 0) {
      const size_t after = strlen(line + at + match);
      if (at + said + after + 1 > size) {
        // (no room for what comes after: the line ends where the secret began)
        line[at] = '\0';
        if (at + said + 1 <= size) memcpy(line + at, kSaid, said + 1);
        return;
      }
      memmove(line + at + said, line + at + match, after + 1);
      memcpy(line + at, kSaid, said);
      at += said;
    } else {
      ++at;
    }
  }
}

static bool space(char each) {
  return each == ' ' || each == '\t' || each == '\r' || each == '\n';
}

void redact(char* line, size_t size) {
  for (size_t r = 0; r < readCount; ++r) {
    const char* value = reads[r].value;
    if (!value) continue;
    const size_t length = strlen(value);
    // (one of a few letters would be found everywhere, and is no secret to speak of)
    if (length >= 4) redactPiece(line, size, value, length);
    // and one over lines (a key, a certificate), a line of it at a time, as it would be
    // said, each without the spaces around it, where it is 8 or more
    if (!strchr(value, '\n')) continue;
    for (const char* each = value; *each;) {
      const char* end = strchr(each, '\n');
      if (!end) end = value + length;
      const char* from = each;
      const char* to = end;
      while (from < to && space(*from)) ++from;
      while (to > from && space(to[-1])) --to;
      if (to - from >= 8) redactPiece(line, size, from, static_cast<size_t>(to - from));
      each = *end ? end + 1 : end;
    }
  }
}

void forgetSecrets() {
  for (size_t i = 0; i < readCount; ++i) {
    if (reads[i].value) wipe(reads[i].value, strlen(reads[i].value));
    reads[i].value = nullptr;
  }
  readCount = 0;
  saidNoRoom = false;
  saidBadName = false;
  forgetPending();
  changed = false;
}

}  // namespace detail

}  // namespace enclose
