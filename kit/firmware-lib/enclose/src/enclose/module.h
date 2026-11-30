// A part of the firmware that does one job (the button, the speaker, Wi-Fi), run by the
// Loop. Its begin() and tick() return at once: nothing in a module ever waits.
#pragma once

#include "enclose/clock.h"

namespace enclose {

class Module {
 public:
  /** What it is called in the log: a word or two. */
  virtual const char* name() const = 0;

  /**
   * Starts it: its pins, its peripheral. False where it could not; the Loop tries it again
   * later, each time a while longer after.
   */
  virtual bool begin() = 0;

  /** Does what is due now, and returns. */
  virtual void tick(Millis now) = 0;

 protected:
  // (never deleted through a Module: none is made after start-up)
  ~Module() = default;
};

}  // namespace enclose
