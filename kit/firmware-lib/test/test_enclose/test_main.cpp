// The library's own tests, run on this computer: copy firmware-lib/test/test_enclose into
// a firmware's test/ and run `node kit/firmware.mjs test <name>`.
#include <enclose.h>
#include <enclose/host.h>
#include <stdio.h>
#include <string.h>
#include <unity.h>

using enclose::Millis;

void setUp() {
  enclose::host::reset();
}
void tearDown() {}

static void every_is_due_at_once_then_each_period() {
  enclose::Every every(100);
  TEST_ASSERT_TRUE(every.due(5));
  TEST_ASSERT_FALSE(every.due(104));
  TEST_ASSERT_TRUE(every.due(105));
  TEST_ASSERT_FALSE(every.due(150));
  TEST_ASSERT_TRUE(every.due(205));
  // after a long stall, once, not once for each period missed
  TEST_ASSERT_TRUE(every.due(1000));
  TEST_ASSERT_FALSE(every.due(1050));
  TEST_ASSERT_TRUE(every.due(1100));
}

static void every_keeps_time_across_the_clock_wrapping() {
  enclose::Every every(100);
  every.due(0xFFFFFFF0u);
  TEST_ASSERT_FALSE(every.due(0x00000010u));
  TEST_ASSERT_TRUE(every.due(0x00000054u));
}

static void reached_across_the_wrap() {
  TEST_ASSERT_TRUE(enclose::reached(0x00000010u, 0xFFFFFFF0u));
  TEST_ASSERT_FALSE(enclose::reached(0xFFFFFFF0u, 0x00000010u));
}

static void backoff_doubles_up_to_the_most() {
  enclose::Backoff backoff(1000, 5000);
  TEST_ASSERT_TRUE(backoff.ready(0));
  backoff.failed(0);
  TEST_ASSERT_EQUAL_UINT32(1000, backoff.wait());
  TEST_ASSERT_FALSE(backoff.ready(999));
  TEST_ASSERT_TRUE(backoff.ready(1000));
  backoff.failed(1000);
  TEST_ASSERT_EQUAL_UINT32(2000, backoff.wait());
  backoff.failed(3000);
  TEST_ASSERT_EQUAL_UINT32(4000, backoff.wait());
  backoff.failed(7000);
  TEST_ASSERT_EQUAL_UINT32(5000, backoff.wait());
  TEST_ASSERT_EQUAL_UINT8(4, backoff.tries());
  backoff.succeeded();
  TEST_ASSERT_TRUE(backoff.ready(7001));
  backoff.failed(8000);
  TEST_ASSERT_EQUAL_UINT32(1000, backoff.wait());
}

enum class Talk { Idle, Recording };

static void state_says_when_entered_and_for_how_long() {
  enclose::State<Talk> talk(Talk::Idle);
  TEST_ASSERT_TRUE(talk.entered());
  TEST_ASSERT_FALSE(talk.entered());
  talk.go(Talk::Recording, 100);
  TEST_ASSERT_TRUE(talk.is(Talk::Recording));
  TEST_ASSERT_TRUE(talk.entered());
  TEST_ASSERT_EQUAL_UINT32(50, talk.in(150));
  talk.go(Talk::Recording, 200);
  TEST_ASSERT_FALSE(talk.entered());
  TEST_ASSERT_EQUAL_UINT32(100, talk.in(200));
}

static void log_lines_are_bounded() {
  ENCLOSE_INFO("wifi", "joined %s", "home");
  TEST_ASSERT_EQUAL_STRING("[I] wifi: joined home", enclose::host::lastLine());
  char long_text[400];
  memset(long_text, 'x', sizeof long_text - 1);
  long_text[sizeof long_text - 1] = 0;
  ENCLOSE_WARN("t", "%s", long_text);
  TEST_ASSERT_EQUAL_size_t(191, strlen(enclose::host::lastLine()));
  const size_t before = enclose::host::lines();
  ENCLOSE_DEBUG("t", "left out below the level");
  TEST_ASSERT_EQUAL_size_t(before, enclose::host::lines());
}

struct Kept {
  uint8_t volume;
  uint8_t channel;
};

static void settings_read_whole_or_the_defaults() {
  enclose::Settings<Kept> kept("talk", 1, Kept{50, 1});
  TEST_ASSERT_FALSE(kept.load());
  TEST_ASSERT_EQUAL_UINT8(50, kept.value().volume);
  kept.value().volume = 70;
  TEST_ASSERT_TRUE(kept.save());
  enclose::Settings<Kept> again("talk", 1, Kept{50, 1});
  TEST_ASSERT_TRUE(again.load());
  TEST_ASSERT_EQUAL_UINT8(70, again.value().volume);
  // a struct of another version is not read
  enclose::Settings<Kept> newer("talk", 2, Kept{40, 2});
  TEST_ASSERT_FALSE(newer.load());
  TEST_ASSERT_EQUAL_UINT8(40, newer.value().volume);
}

class Counter : public enclose::Module {
 public:
  explicit Counter(int failures, Millis takes = 0) : failures_(failures), takes_(takes) {}
  const char* name() const override { return "counter"; }
  bool begin() override { return failures_-- <= 0; }
  void tick(Millis) override {
    ++ticks;
    enclose::host::advance(takes_);
  }
  int ticks = 0;

 private:
  int failures_;
  Millis takes_;
};

static void loop_runs_modules_retries_and_feeds_the_watchdog() {
  Counter steady(0);
  Counter shy(2);
  enclose::Loop app(50, 4000);
  app.add(steady);
  app.add(shy);
  app.begin();
  TEST_ASSERT_EQUAL_UINT32(4000, enclose::host::watchdogTimeout());
  TEST_ASSERT_EQUAL_size_t(1, app.running());
  app.tick();
  TEST_ASSERT_EQUAL_INT(1, steady.ticks);
  TEST_ASSERT_EQUAL_INT(0, shy.ticks);
  TEST_ASSERT_EQUAL_UINT32(1, enclose::host::feeds());
  enclose::host::advance(1000);  // its first retry: fails again, waits 2 s
  app.tick();
  TEST_ASSERT_EQUAL_size_t(1, app.running());
  enclose::host::advance(2000);
  app.tick();
  TEST_ASSERT_EQUAL_size_t(2, app.running());
  app.tick();
  TEST_ASSERT_EQUAL_INT(1, shy.ticks);
}

static void loop_says_a_slow_tick() {
  Counter slow(0, 80);
  enclose::Loop app(50, 4000);
  app.add(slow);
  app.begin();
  app.tick();
  TEST_ASSERT_EQUAL_STRING("[W] loop: counter took 80 ms: a tick should do what is due and return",
                           enclose::host::lastLine());
}

static void loop_says_what_the_board_runs_when_asked() {
  enclose::Loop app(50, 4000);
  app.begin();
  const size_t before = enclose::host::lines();
  // (not at what only begins as the question does, nor until all of it has come)
  enclose::host::type("enclose\nencl");
  app.tick();
  TEST_ASSERT_EQUAL_size_t(before, enclose::host::lines());
  enclose::host::type("ose?\n");
  app.tick();
  TEST_ASSERT_EQUAL_size_t(before + 1, enclose::host::lines());
  TEST_ASSERT_EQUAL_INT(0, strncmp("enclose! ", enclose::host::lastLine(), 9));
}

static const char* ledArgs = nullptr;
static int ledRuns = 0;
static void led(const char* args) {
  ++ledRuns;
  ledArgs = args;
  ENCLOSE_INFO("led", "%s", args);
}

static void loop_runs_a_command_a_line_names() {
  TEST_ASSERT_TRUE(enclose::command("led", led, "led cycle: red, green, then blue"));
  TEST_ASSERT_FALSE(enclose::command("led", led));
  enclose::Loop app(50, 4000);
  app.begin();
  // (not until its line has ended)
  enclose::host::type("  led   cycle");
  app.tick();
  TEST_ASSERT_EQUAL_INT(0, ledRuns);
  enclose::host::type("\r\n");
  app.tick();
  TEST_ASSERT_EQUAL_INT(1, ledRuns);
  TEST_ASSERT_EQUAL_STRING("[I] led: cycle", enclose::host::lastLine());
  // a word that only begins as a command's name is not it
  enclose::host::type("ledx\n");
  app.tick();
  TEST_ASSERT_EQUAL_INT(1, ledRuns);
  TEST_ASSERT_EQUAL_STRING("[W] enclose: no command ledx: help says those there are",
                           enclose::host::lastLine());
  enclose::host::type("help\n");
  app.tick();
  TEST_ASSERT_EQUAL_STRING("[I] enclose: led: led cycle: red, green, then blue",
                           enclose::host::lastLine());
  // asked what it runs, it answers that, and it is no command
  enclose::host::type("\nenclose?\n");
  app.tick();
  TEST_ASSERT_EQUAL_INT(0, strncmp("enclose! ", enclose::host::lastLine(), 9));
  // a line too long for any command is let go whole
  char longLine[200];
  memset(longLine, 'x', sizeof longLine - 2);
  memcpy(longLine, "led ", 4);
  longLine[sizeof longLine - 2] = '\n';
  longLine[sizeof longLine - 1] = 0;
  enclose::host::type(longLine);
  for (int i = 0; i < 8; ++i) app.tick();
  TEST_ASSERT_EQUAL_INT(1, ledRuns);
}

/** Sends a line to the board, as the app does, and gives back its answer. */
static const char* told(enclose::Loop& app, const char* line) {
  enclose::host::type(line);
  enclose::host::type("\n");
  // (the loop reads 32 bytes a tick)
  for (int i = 0; i < 4; ++i) app.tick();
  return enclose::host::lastLine();
}

static void a_secret_is_sent_kept_and_read() {
  enclose::Loop app(50, 4000);
  app.begin();
  // none yet: "", and the log says so once
  TEST_ASSERT_EQUAL_STRING("", enclose::secret("WIFI_PASSWORD"));
  TEST_ASSERT_EQUAL_STRING(
      "[W] enclose: no secret WIFI_PASSWORD yet: the app sends it after a flash, once it is given",
      enclose::host::lastLine());
  const size_t said = enclose::host::lines();
  enclose::secret("WIFI_PASSWORD");
  TEST_ASSERT_EQUAL_size_t(said, enclose::host::lines());
  // sent in hex, a piece at a time ("hunter2!")
  TEST_ASSERT_EQUAL_STRING("enclose-secret ok", told(app, "enclose-secret set WIFI_PASSWORD"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret ok", told(app, "enclose-secret add 68756e74"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret ok", told(app, "enclose-secret add 65723221"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret ok", told(app, "enclose-secret keep"));
  TEST_ASSERT_EQUAL_STRING("hunter2!", enclose::host::kept("WIFI_PASSWORD"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret listed 1 firmware", told(app, "enclose-secret list"));
  TEST_ASSERT_TRUE(enclose::host::wrote("enclose-secret has WIFI_PASSWORD"));
  // what changed restarts the board, once
  TEST_ASSERT_FALSE(enclose::host::restarted());
  TEST_ASSERT_EQUAL_STRING("enclose-secret restarting", told(app, "enclose-secret done"));
  TEST_ASSERT_TRUE(enclose::host::restarted());
  TEST_ASSERT_EQUAL_STRING("enclose-secret unchanged", told(app, "enclose-secret done"));
  // after the restart, it reads
  enclose::detail::forgetSecrets();
  TEST_ASSERT_EQUAL_STRING("hunter2!", enclose::secret("WIFI_PASSWORD"));
  // the same value again changes nothing
  told(app, "enclose-secret set WIFI_PASSWORD");
  told(app, "enclose-secret add 68756e7465723221");
  TEST_ASSERT_EQUAL_STRING("enclose-secret ok", told(app, "enclose-secret keep"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret unchanged", told(app, "enclose-secret done"));
  // and erased, it is gone, from the list too
  TEST_ASSERT_EQUAL_STRING("enclose-secret ok", told(app, "enclose-secret erase WIFI_PASSWORD"));
  TEST_ASSERT_NULL(enclose::host::kept("WIFI_PASSWORD"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret listed 0 firmware", told(app, "enclose-secret list"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret restarting", told(app, "enclose-secret done"));
}

static void a_secret_is_listed_by_its_name_alone() {
  enclose::Loop app(50, 4000);
  app.begin();
  told(app, "enclose-secret set API_KEY");
  told(app, "enclose-secret add 6b6579");
  told(app, "enclose-secret keep");
  TEST_ASSERT_EQUAL_STRING("enclose-secret listed 1 firmware", told(app, "enclose-secret list"));
  TEST_ASSERT_TRUE(enclose::host::wrote("enclose-secret has API_KEY"));
  // one that was never kept erases as well, as nothing
  TEST_ASSERT_EQUAL_STRING("enclose-secret restarting", told(app, "enclose-secret done"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret ok", told(app, "enclose-secret erase NOT_KEPT"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret unchanged", told(app, "enclose-secret done"));
  TEST_ASSERT_EQUAL_STRING("key", enclose::host::kept("API_KEY"));
}

static void a_secret_sent_wrong_is_refused() {
  enclose::Loop app(50, 4000);
  app.begin();
  TEST_ASSERT_EQUAL_STRING("enclose-secret no set a name first",
                           told(app, "enclose-secret add 6869"));
  TEST_ASSERT_EQUAL_STRING(
      "enclose-secret no a name is a capital, then capitals, digits and _, 15 at most",
      told(app, "enclose-secret set wifi"));
  TEST_ASSERT_EQUAL_STRING(
      "enclose-secret no a name is a capital, then capitals, digits and _, 15 at most",
      told(app, "enclose-secret set A_NAME_TOO_LONG_X"));
  told(app, "enclose-secret set TOKEN");
  TEST_ASSERT_EQUAL_STRING("enclose-secret no that is not hex", told(app, "enclose-secret add 6g"));
  // (what was begun is let go: nothing to keep)
  TEST_ASSERT_EQUAL_STRING("enclose-secret no set a name first", told(app, "enclose-secret keep"));
  told(app, "enclose-secret set TOKEN");
  TEST_ASSERT_EQUAL_STRING("enclose-secret no a secret holds no 0 byte",
                           told(app, "enclose-secret add 6800"));
  told(app, "enclose-secret set TOKEN");
  TEST_ASSERT_EQUAL_STRING("enclose-secret no nothing to keep: erase takes a secret away",
                           told(app, "enclose-secret keep"));
  TEST_ASSERT_EQUAL_STRING("enclose-secret no say list, set, add, keep, erase or done",
                           told(app, "enclose-secret show TOKEN"));
  TEST_ASSERT_NULL(enclose::host::kept("TOKEN"));
  // a name the code gets wrong reads as none
  TEST_ASSERT_EQUAL_STRING("", enclose::secret("wifi"));
  // a board keeps so many, and no more
  char line[48];
  for (size_t i = 0; i < enclose::kMostSecrets; ++i) {
    snprintf(line, sizeof line, "enclose-secret set S%u", static_cast<unsigned>(i));
    told(app, line);
    told(app, "enclose-secret add 78");
    TEST_ASSERT_EQUAL_STRING("enclose-secret ok", told(app, "enclose-secret keep"));
  }
  told(app, "enclose-secret set ONE_MORE");
  told(app, "enclose-secret add 78");
  TEST_ASSERT_EQUAL_STRING("enclose-secret no a board keeps 8 secrets at most",
                           told(app, "enclose-secret keep"));
  // (one already kept may still change)
  told(app, "enclose-secret set S0");
  told(app, "enclose-secret add 79");
  TEST_ASSERT_EQUAL_STRING("enclose-secret ok", told(app, "enclose-secret keep"));
  TEST_ASSERT_EQUAL_STRING("y", enclose::host::kept("S0"));
}

static void a_secret_is_never_said_in_the_log() {
  enclose::Loop app(50, 4000);
  app.begin();
  told(app, "enclose-secret set WIFI_PASSWORD");
  told(app, "enclose-secret add 68756e7465723221");  // hunter2!
  told(app, "enclose-secret keep");
  enclose::detail::forgetSecrets();
  const char* password = enclose::secret("WIFI_PASSWORD");
  ENCLOSE_INFO("wifi", "joining with %s, then %s.", password, password);
  TEST_ASSERT_EQUAL_STRING("[I] wifi: joining with [secret], then [secret].",
                           enclose::host::lastLine());
  // nor the part of it there was room for, at the end of a line cut short
  char padded[200];
  memset(padded, 'x', 183);
  padded[183] = 0;
  ENCLOSE_INFO("w", "%s%s", padded, password);
  TEST_ASSERT_NULL(strstr(enclose::host::lastLine(), "hunt"));
  // (and the secret itself is as it was)
  TEST_ASSERT_EQUAL_STRING("hunter2!", password);
  // one over lines (a key), each line of it said on its own
  told(app, "enclose-secret set DEVICE_KEY");
  told(app, "enclose-secret add 424547494e2d4b45590a20204d494942566749424144414e0a454e442d4b4559");
  told(app, "enclose-secret keep");
  enclose::detail::forgetSecrets();
  enclose::secret("DEVICE_KEY");
  ENCLOSE_INFO("tls", "key line MIIBVgIBADAN read");
  TEST_ASSERT_EQUAL_STRING("[I] tls: key line [secret] read", enclose::host::lastLine());
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(every_is_due_at_once_then_each_period);
  RUN_TEST(every_keeps_time_across_the_clock_wrapping);
  RUN_TEST(reached_across_the_wrap);
  RUN_TEST(backoff_doubles_up_to_the_most);
  RUN_TEST(state_says_when_entered_and_for_how_long);
  RUN_TEST(log_lines_are_bounded);
  RUN_TEST(settings_read_whole_or_the_defaults);
  RUN_TEST(loop_runs_modules_retries_and_feeds_the_watchdog);
  RUN_TEST(loop_says_a_slow_tick);
  RUN_TEST(loop_says_what_the_board_runs_when_asked);
  RUN_TEST(loop_runs_a_command_a_line_names);
  RUN_TEST(a_secret_is_sent_kept_and_read);
  RUN_TEST(a_secret_is_listed_by_its_name_alone);
  RUN_TEST(a_secret_is_never_said_in_the_log);
  RUN_TEST(a_secret_sent_wrong_is_refused);
  return UNITY_END();
}
