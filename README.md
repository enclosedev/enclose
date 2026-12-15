# Enclose

A desktop workbench for CAD projects that are built from code
([enclose.dev](https://enclose.dev)). You look at the model in 3D, click the part you
mean, say what should change, and the coding agent on your machine (Claude Code, Codex,
Antigravity CLI, Grok or opencode) edits the project and rebuilds it.

The circuit boards that go in a model are designed with
[tscircuit](https://tscircuit.com), and drawn in the app with its libraries.

Early days: for macOS and Linux, and of CAD files it opens STEP, STL and OBJ.

## Install

Download the latest version from
[GitHub Releases](https://github.com/enclosedev/enclose/releases/latest): the disk image
that ends in `arm64` for Apple silicon, `x64` for Intel, or on Linux the AppImage, deb,
pacman package or rpm. It needs macOS 13 or newer, or Linux on x86_64 or aarch64; one of
[Claude Code](https://code.claude.com/docs/en/overview),
[Codex](https://learn.chatgpt.com/docs/codex/cli),
[Antigravity CLI](https://antigravity.google/docs/getting-started?tab=cli),
[Grok](https://x.ai/cli) or
[opencode](https://opencode.ai/docs), installed and signed in; and for circuit boards and
firmware, [Node.js](https://nodejs.org). Firmware's own tests want a compiler as well: the
Xcode command line tools on a Mac, or on Linux a C++ compiler (`build-essential` on
Debian and Ubuntu, `gcc-c++` on Fedora, `base-devel` on Arch). On Linux firmware also
wants `python3-venv` on Debian and Ubuntu, where the system's Python is used, and leave
to open a board's serial port (`sudo usermod -aG dialout $USER`, `uucp` on Arch, then log
out and in); on Ubuntu, `brltty` can take a board with a CH340 for its own
(`sudo apt remove brltty`).
[docs/install.md](docs/install.md#what-it-needs) has the whole of it.

## Documentation

[docs/](docs/README.md): installing, how the app works, and running it from source.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) says how.

## License

[AGPL-3.0](LICENSE). [NOTICE.md](NOTICE.md) has the copyright, an added permission for
the Claude Agent SDK, and what came from others.
