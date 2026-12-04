// The firmware's log, on the serial port, a line at a time:
//
//   ENCLOSE_INFO("wifi", "joined %s", ssid);    ->  [I] wifi: joined home
//
// Levels: ERROR, WARN, INFO and DEBUG. Below ENCLOSE_LOG_LEVEL (INFO, unless the build
// says otherwise: -DENCLOSE_LOG_LEVEL=3 for DEBUG) a line is not even built in. Never log
// from an interrupt handler.
#pragma once

namespace enclose {

enum class Level : unsigned char { Error = 0, Warn = 1, Info = 2, Debug = 3 };

/** A line of the log, made as printf makes it, cut short where it is longer than a line. */
void log(Level level, const char* tag, const char* format, ...)
    __attribute__((format(printf, 3, 4)));

}  // namespace enclose

#ifndef ENCLOSE_LOG_LEVEL
#define ENCLOSE_LOG_LEVEL 2
#endif

#define ENCLOSE_LOG_AT(level, number, tag, ...)                                 \
  do {                                                                          \
    if (ENCLOSE_LOG_LEVEL >= (number)) ::enclose::log(level, tag, __VA_ARGS__); \
  } while (0)

#define ENCLOSE_ERROR(tag, ...) ENCLOSE_LOG_AT(::enclose::Level::Error, 0, tag, __VA_ARGS__)
#define ENCLOSE_WARN(tag, ...) ENCLOSE_LOG_AT(::enclose::Level::Warn, 1, tag, __VA_ARGS__)
#define ENCLOSE_INFO(tag, ...) ENCLOSE_LOG_AT(::enclose::Level::Info, 2, tag, __VA_ARGS__)
#define ENCLOSE_DEBUG(tag, ...) ENCLOSE_LOG_AT(::enclose::Level::Debug, 3, tag, __VA_ARGS__)
