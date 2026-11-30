// What the firmware keeps across restarts (a volume, a channel, which network), as one
// plain struct of its own, read whole or not at all:
//
//   struct Kept { uint8_t volume; uint8_t channel; };
//   enclose::Settings<Kept> kept("talk", 1, Kept{50, 1});
//   kept.load();                 // the defaults, where nothing was kept or it was another version
//   kept.value().volume = 70;
//   kept.save();
//
// The key is a word of 15 letters at most. Raise the version whenever the struct changes:
// what was kept under another version is not read, and the defaults are used instead.
// Never keep a secret here: it is not encrypted.
#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "enclose/platform.h"

namespace enclose {

namespace detail {
uint32_t crc32(const void* data, size_t size);
}

template <typename T>
class Settings {
  static_assert(__is_trivially_copyable(T),
                "Settings keep a plain struct: numbers, bools and fixed arrays, no pointers");

 public:
  Settings(const char* key, uint16_t version, const T& defaults)
      : key_(key), version_(version), defaults_(defaults), value_(defaults) {}

  /** Read what was kept: false, and the defaults, where none was, or it does not read whole. */
  bool load() {
    Stored stored;
    const bool read = platform::load(key_, &stored, sizeof stored) && stored.magic == kMagic &&
                      stored.version == version_ && stored.size == sizeof(T) &&
                      stored.crc == detail::crc32(&stored.value, sizeof(T));
    value_ = read ? stored.value : defaults_;
    return read;
  }

  /** Keep the value as it is now: false where it could not be written. */
  bool save() {
    Stored stored;
    memset(&stored, 0, sizeof stored);
    stored.magic = kMagic;
    stored.version = version_;
    stored.size = sizeof(T);
    stored.value = value_;
    stored.crc = detail::crc32(&stored.value, sizeof(T));
    return platform::save(key_, &stored, sizeof stored);
  }

  T& value() { return value_; }
  const T& value() const { return value_; }

  /** Back to the defaults (kept only once saved). */
  void reset() { value_ = defaults_; }

 private:
  static const uint32_t kMagic = 0x31434E45;  // "ENC1"
  struct Stored {
    uint32_t magic;
    uint16_t version;
    uint16_t size;
    uint32_t crc;
    T value;
  };

  const char* key_;
  uint16_t version_;
  T defaults_;
  T value_;
};

}  // namespace enclose
