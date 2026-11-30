// A state machine's state: which, since when, and whether it was just entered.
//
//   enum class Talk { Idle, Recording, Sending };
//   enclose::State<Talk> talk(Talk::Idle);
//   switch (talk.current()) {
//     case Talk::Recording:
//       if (talk.entered()) startRecording();
//       if (!pressed || talk.in(now) > 30000) talk.go(Talk::Sending, now);
//       break;
//     ...
//   }
#pragma once

#include "enclose/clock.h"

namespace enclose {

template <typename S>
class State {
 public:
  explicit State(S first) : current_(first) {}

  S current() const { return current_; }
  bool is(S state) const { return current_ == state; }

  /** Go to another state, from now. Going to the one it is in changes nothing. */
  void go(S next, Millis now) {
    if (next == current_) return;
    current_ = next;
    since_ = now;
    entered_ = true;
  }

  /** True once after it goes to a state: for what is done on entering it. */
  bool entered() {
    const bool was = entered_;
    entered_ = false;
    return was;
  }

  /** How long it has been in this state. */
  Millis in(Millis now) const { return now - since_; }

 private:
  S current_;
  Millis since_ = 0;
  bool entered_ = true;
};

}  // namespace enclose
