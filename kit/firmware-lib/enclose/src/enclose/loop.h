// What runs the firmware's modules, each in turn, over and over, and feeds the watchdog
// only when they all returned. main.cpp makes the modules, adds them, and runs this:
//
//   Button button;
//   Speaker speaker;
//   enclose::Loop app;
//
//   void setup() {
//     enclose::start();
//     app.add(button);
//     app.add(speaker);
//     app.begin();
//   }
//
//   void loop() { app.tick(); }
#pragma once

#include <stddef.h>

#include "enclose/backoff.h"
#include "enclose/every.h"
#include "enclose/module.h"

namespace enclose {

class Loop {
 public:
  /**
   * `budget`: how long a module's tick may take before the log says it is slow.
   * `watchdog`: how long the loop may not come round before the chip is restarted.
   */
  explicit Loop(Millis budget = 50, Millis watchdog = 8000)
      : budget_(budget), watchdog_(watchdog) {}

  /** Add a module, in the order they run: false where there are too many. */
  bool add(Module& module);

  /** Start the watchdog, and begin each module: one that fails is tried again later. */
  void begin();

  /**
   * Tick each module once, begin again any that has not started, answer where the board
   * was asked what it runs (see start.h), and feed the watchdog.
   */
  void tick();

  /** How many modules are running, of those added. */
  size_t running() const;

 private:
  struct Slot {
    Module* module = nullptr;
    bool started = false;
    Backoff retry{1000, 60000};
  };
  void start(Slot& slot, Millis now);

  Slot slots_[16];
  size_t count_ = 0;
  Millis budget_;
  Millis watchdog_;
  Every slowSaid_{10000};
};

}  // namespace enclose
