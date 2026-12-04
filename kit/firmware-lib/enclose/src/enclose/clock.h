// The time, in milliseconds since the chip started. It wraps every 49 days, so times are
// compared by their difference, never by which is larger.
#pragma once

#include <stdint.h>

namespace enclose {

using Millis = uint32_t;

/** Whether the moment `at` has come, by `now`: right across the clock wrapping round. */
inline bool reached(Millis now, Millis at) {
  return static_cast<int32_t>(now - at) >= 0;
}

}  // namespace enclose
