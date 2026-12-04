// The chip's side of the library, on the Arduino framework.
#if defined(ARDUINO)

#include <Arduino.h>

#include "enclose/platform.h"

#if defined(ESP32)
#include <Preferences.h>
#include <esp_system.h>
#include <esp_task_wdt.h>
#if __has_include(<esp_idf_version.h>)
#include <esp_idf_version.h>
#endif
#elif defined(ARDUINO_ARCH_AVR)
#include <avr/wdt.h>
#endif

namespace enclose {
namespace platform {

Millis millis() {
  return ::millis();
}

void begin(uint32_t baud) {
  Serial.begin(baud);
  // a chip whose USB is its serial port has it a moment after start: wait a second at most
  const unsigned long began = ::millis();
  while (!Serial && ::millis() - began < 1000) {
  }
}

void write(const char* line) {
  Serial.println(line);
}

int read() {
  return Serial.available() > 0 ? Serial.read() : -1;
}

#if defined(ESP32)

void watchdogBegin(Millis timeout) {
#if defined(ESP_IDF_VERSION_MAJOR) && ESP_IDF_VERSION_MAJOR >= 5
  esp_task_wdt_config_t config = {};
  config.timeout_ms = timeout;
  config.idle_core_mask = 0;
  config.trigger_panic = true;
  if (esp_task_wdt_reconfigure(&config) != ESP_OK) esp_task_wdt_init(&config);
#else
  esp_task_wdt_init((timeout + 999) / 1000, true);
#endif
  esp_task_wdt_add(nullptr);
}

void watchdogFeed() {
  esp_task_wdt_reset();
}
bool hasWatchdog() {
  return true;
}
bool hasSettings() {
  return true;
}

bool load(const char* key, void* data, size_t size) {
  Preferences kept;
  if (!kept.begin("enclose", false)) return false;
  const bool read =
      kept.isKey(key) && kept.getBytesLength(key) == size && kept.getBytes(key, data, size) == size;
  kept.end();
  return read;
}

bool save(const char* key, const void* data, size_t size) {
  if (strlen(key) > 15) return false;
  Preferences kept;
  if (!kept.begin("enclose", false)) return false;
  const bool written = kept.putBytes(key, data, size) == size;
  kept.end();
  return written;
}

// (secrets apart from the settings, in a namespace of their own)
int secretLoad(const char* name, char* into, size_t room) {
  Preferences kept;
  if (!kept.begin("enclose-secret", true)) return -1;
  int length = -1;
  if (kept.isKey(name)) {
    const size_t size = kept.getBytesLength(name);
    length = static_cast<int>(size);
    if (into && room > size) {
      if (kept.getBytes(name, into, size) == size)
        into[size] = '\0';
      else
        length = -1;
    }
  }
  kept.end();
  return length;
}

bool secretSave(const char* name, const char* value) {
  if (strlen(name) > 15) return false;
  Preferences kept;
  if (!kept.begin("enclose-secret", false)) return false;
  const size_t size = strlen(value);
  const bool written = kept.putBytes(name, value, size) == size;
  kept.end();
  return written;
}

bool secretErase(const char* name) {
  Preferences kept;
  if (!kept.begin("enclose-secret", false)) return false;
  const bool erased = !kept.isKey(name) || kept.remove(name);
  kept.end();
  return erased;
}

const char* resetReason() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON:
      return "power on";
    case ESP_RST_EXT:
      return "the reset pin";
    case ESP_RST_SW:
      return "a restart by the firmware";
    case ESP_RST_PANIC:
      return "a crash";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT:
      return "the watchdog";
    case ESP_RST_BROWNOUT:
      return "a brown-out (the supply dipped)";
    case ESP_RST_DEEPSLEEP:
      return "deep sleep";
    default:
      return nullptr;
  }
}

void restart() {
  Serial.flush();
  ESP.restart();
}

#elif defined(ARDUINO_ARCH_AVR)

void watchdogBegin(Millis timeout) {
  wdt_enable(timeout >= 8000   ? WDTO_8S
             : timeout >= 4000 ? WDTO_4S
             : timeout >= 2000 ? WDTO_2S
             : timeout >= 1000 ? WDTO_1S
                               : WDTO_500MS);
}

void watchdogFeed() {
  wdt_reset();
}
bool hasWatchdog() {
  return true;
}
bool hasSettings() {
  return false;
}
bool load(const char*, void*, size_t) {
  return false;
}
bool save(const char*, const void*, size_t) {
  return false;
}
const char* resetReason() {
  return nullptr;
}

void restart() {
  Serial.flush();
  wdt_enable(WDTO_15MS);
  for (;;) {
  }
}

#else

// (other chips: no watchdog nor settings yet, which start() says in the log)
void watchdogBegin(Millis) {}
void watchdogFeed() {}
bool hasWatchdog() {
  return false;
}
bool hasSettings() {
  return false;
}
bool load(const char*, void*, size_t) {
  return false;
}
bool save(const char*, const void*, size_t) {
  return false;
}
const char* resetReason() {
  return nullptr;
}
void restart() {}

#endif

}  // namespace platform
}  // namespace enclose

#endif
