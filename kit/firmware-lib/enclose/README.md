# enclose

What every firmware Enclose makes is built on, the same in each: a loop that runs the
firmware's modules without any of them waiting, the clock, timers, retries, states,
the log, settings kept across restarts, secrets sent by the app, and the watchdog.
`kit/firmware.md` says how it is used.

The script (`kit/firmware.mjs`) writes this folder into each firmware's `lib/enclose/`,
at init and at every build, so it is always the app's own: never edit it there.
