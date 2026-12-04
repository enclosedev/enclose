// Something done every so often, without waiting for it:
//
//   enclose::Every reading(500);
//   void tick(enclose::Millis now) { if (reading.due(now)) read(); }
#pragma once

#include "enclose/clock.h"

namespace enclose {

class Every {
 public:
  explicit Every(Millis period) : period_(period) {}

  /** Whether it is time: the first time it is asked, and then once each period. */
  bool due(Millis now) {
    if (!started_) {
      restart(now);
      return true;
    }
    if (now - last_ < period_) return false;
    // it keeps its rhythm, but after a long stall it does not make up every time missed
    last_ = now - last_ >= 2 * period_ ? now : last_ + period_;
    return true;
  }

  /** Begin the period again from now: the next time is a whole period away. */
  void restart(Millis now) {
    started_ = true;
    last_ = now;
  }

  Millis period() const { return period_; }
  void setPeriod(Millis period) { period_ = period; }

 private:
  Millis period_;
  Millis last_ = 0;
  bool started_ = false;
};

}  // namespace enclose
