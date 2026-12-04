// Trying something again that failed (Wi-Fi, a server, a sensor that did not answer),
// each time a while longer after the last, up to a most:
//
//   enclose::Backoff joining(1000, 60000);
//   if (!joined && joining.ready(now)) { if (join()) joining.succeeded(); else joining.failed(now);
//   }
#pragma once

#include "enclose/clock.h"

namespace enclose {

class Backoff {
 public:
  Backoff(Millis first, Millis most) : first_(first), most_(most) {}

  /** Whether to try now: at once the first time, and after the wait once it has failed. */
  bool ready(Millis now) const { return tries_ == 0 || reached(now, next_); }

  /** It failed: the next try waits twice as long as the last did, up to the most. */
  void failed(Millis now) {
    Millis wait = first_;
    for (uint8_t i = 0; i < tries_ && wait < most_; ++i) wait *= 2;
    if (wait > most_) wait = most_;
    if (tries_ < 255) ++tries_;
    wait_ = wait;
    next_ = now + wait;
  }

  /** It worked: the next failure begins again from the first wait. */
  void succeeded() { tries_ = 0; }

  /** How many times in a row it has failed. */
  uint8_t tries() const { return tries_; }
  /** How long it waits before the next try, after the last failure. */
  Millis wait() const { return tries_ ? wait_ : 0; }

 private:
  Millis first_;
  Millis most_;
  Millis wait_ = 0;
  Millis next_ = 0;
  uint8_t tries_ = 0;
};

}  // namespace enclose
