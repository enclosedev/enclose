// The library on this computer, where the tests run (PlatformIO's native environment).
#if !defined(ARDUINO) && !defined(ESP_PLATFORM) && \
    (defined(__unix__) || defined(__APPLE__) || defined(_WIN32))

#include <stdio.h>
#include <stdlib.h>

#include <map>
#include <string>

#include "enclose/host.h"
#include "enclose/platform.h"

namespace enclose {
namespace {

Millis clock_ = 0;
std::string last_;
size_t lines_ = 0;
uint32_t feeds_ = 0;
Millis watchdog_ = 0;
std::map<std::string, std::string> kept_;
std::string typed_;

}  // namespace

namespace platform {

Millis millis() {
  return clock_;
}
void begin(uint32_t) {}

void write(const char* line) {
  last_ = line;
  ++lines_;
  if (getenv("ENCLOSE_QUIET") == nullptr) printf("%s\n", line);
}

int read() {
  if (typed_.empty()) return -1;
  const int byte = static_cast<unsigned char>(typed_.front());
  typed_.erase(0, 1);
  return byte;
}

void watchdogBegin(Millis timeout) {
  watchdog_ = timeout;
}
void watchdogFeed() {
  ++feeds_;
}
bool hasWatchdog() {
  return true;
}
bool hasSettings() {
  return true;
}

bool load(const char* key, void* data, size_t size) {
  const auto found = kept_.find(key);
  if (found == kept_.end() || found->second.size() != size) return false;
  found->second.copy(static_cast<char*>(data), size);
  return true;
}

bool save(const char* key, const void* data, size_t size) {
  kept_[key] = std::string(static_cast<const char*>(data), size);
  return true;
}

const char* resetReason() {
  return nullptr;
}
void restart() {}

}  // namespace platform

namespace host {

void reset() {
  clock_ = 0;
  last_.clear();
  lines_ = 0;
  feeds_ = 0;
  watchdog_ = 0;
  kept_.clear();
  typed_.clear();
}

void type(const char* text) {
  typed_ += text;
}

void setMillis(Millis now) {
  clock_ = now;
}
void advance(Millis by) {
  clock_ += by;
}
const char* lastLine() {
  return last_.c_str();
}
size_t lines() {
  return lines_;
}
uint32_t feeds() {
  return feeds_;
}
Millis watchdogTimeout() {
  return watchdog_;
}

}  // namespace host
}  // namespace enclose

#endif
