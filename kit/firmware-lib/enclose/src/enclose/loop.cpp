#include "enclose/loop.h"

#include "enclose/log.h"
#include "enclose/platform.h"
#include "enclose/start.h"

namespace enclose {

bool Loop::add(Module& module) {
  if (count_ >= sizeof slots_ / sizeof slots_[0]) {
    ENCLOSE_ERROR("loop", "too many modules: %s left out", module.name());
    return false;
  }
  slots_[count_++].module = &module;
  return true;
}

void Loop::begin() {
  platform::watchdogBegin(watchdog_);
  for (size_t i = 0; i < count_; ++i) start(slots_[i], platform::millis());
}

void Loop::start(Slot& slot, Millis now) {
  if (slot.module->begin()) {
    slot.started = true;
    slot.retry.succeeded();
    ENCLOSE_DEBUG("loop", "%s started", slot.module->name());
    return;
  }
  slot.retry.failed(now);
  ENCLOSE_WARN("loop", "%s did not start: trying again in %lu s", slot.module->name(),
               static_cast<unsigned long>(slot.retry.wait() / 1000));
}

void Loop::tick() {
  for (size_t i = 0; i < count_; ++i) {
    Slot& slot = slots_[i];
    const Millis now = platform::millis();
    if (!slot.started) {
      if (slot.retry.ready(now)) start(slot, now);
      continue;
    }
    slot.module->tick(now);
    const Millis took = platform::millis() - now;
    if (took > budget_ && slowSaid_.due(now))
      ENCLOSE_WARN("loop", "%s took %lu ms: a tick should do what is due and return",
                   slot.module->name(), static_cast<unsigned long>(took));
  }
  // (and says what the board runs, where it was asked on the serial port)
  listen();
  platform::watchdogFeed();
}

size_t Loop::running() const {
  size_t running = 0;
  for (size_t i = 0; i < count_; ++i) running += slots_[i].started ? 1 : 0;
  return running;
}

}  // namespace enclose
