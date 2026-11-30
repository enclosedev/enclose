// The first thing setup() does: the serial port, and the log's first lines, saying what
// the board runs and why it started:
//
//   [I] enclose: talk-speaker 1.2.1-dev+3f2a9c1b, board revision A, source 3f2a9c1b6d0e4a7f
//   [W] enclose: started after the watchdog
#pragma once

#include <stdint.h>

namespace enclose {

void start(uint32_t baud = 115200);

}  // namespace enclose
