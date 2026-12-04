// A secret the firmware needs (a Wi-Fi password, a key), kept on the board and never in
// its code: the user pastes it in the app's chat when the agent asks for it, the app keeps
// it encrypted on the computer, and sends it to the board over USB after a flash. It is
// kept across restarts and reflashes.
//
//   const char* password = enclose::secret("WIFI_PASSWORD");
//   if (!*password) return;   // not sent yet: the log says so, once
//
// A name is a capital letter, then capitals, digits and _, 15 at most. What it gives back
// lasts as long as the board runs; a value the app changes is read after the restart the
// app has the board make. On a chip with nowhere to keep settings, every secret is "".
//
// How the app sends them, a line at a time on the serial port, each answered with a line
// that begins "enclose-secret " (never with a value):
//
//   enclose-secret list          has NAME, a line each, then listed <count> <firmware>
//   enclose-secret set NAME      ok: a value for NAME begins
//   enclose-secret add 6869...   ok: up to 32 bytes of it, in hex
//   enclose-secret keep          ok: kept, in place of what was
//   enclose-secret erase NAME    ok
//   enclose-secret done          restarting, where something changed; unchanged, where not
//
// and "no <why>" where it cannot. Nothing it answers says anything of a value, not even
// a hash of it, which a short password could be found from: the app sends them all
// each time, and only one that differs from what is kept is written.
//
// A secret is kept in the chip's flash, where anyone who has the board in hand can read
// it unless the chip's flash is encrypted. A secret read here is never said in the log:
// a line of it that has one in it says [secret] in its place. Never print one, nor send
// it anywhere but where it is for (the Wi-Fi password to the Wi-Fi).
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace enclose {

/** How long a secret's name and value may be, and how many a board keeps. */
constexpr size_t kLongestSecretName = 15;
constexpr size_t kLongestSecret = 2048;
#if defined(ARDUINO_ARCH_AVR)
constexpr size_t kMostSecrets = 0;
#else
constexpr size_t kMostSecrets = 8;
#endif

/** The secret kept under `name`: "" where none has been sent. */
const char* secret(const char* name);

/** A line from the app, after "enclose-secret" and the spaces after it (see above). */
void secretLine(const char* line);

namespace detail {
bool secretName(const char* name, size_t length);
/** Every secret read, and one being sent, let go: for the tests, on this computer. */
void forgetSecrets();
/** A line of the log with each secret read put out of it: [secret] in its place. */
void redact(char* line, size_t size);
}  // namespace detail

}  // namespace enclose
