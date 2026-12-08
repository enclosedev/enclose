# Usage data

Enclose counts how it is used, so that what is worked on next is what people use. The
installed app sends that count to [PostHog](https://posthog.com). Run from a checkout,
it sends nothing.

The app needs no account, and what it sends is tied to none, even when you are signed in
to an Enclose account. It goes under a name made up for your installation, a random one,
the first time the app is run.

## What is sent

Each thing counted is an event: its name, and a few words and numbers that say which.

| Event | What goes with it |
|---|---|
| `app opened` | |
| `project added` | Whether it was new, an example, CAD files, a folder, an Enclose file or a share's link; which example; how many CAD files; for an Enclose file, how many projects it held; for a new one, whether it was started in a group already there |
| `projects ported` | As the app opened after it was updated, how many projects were put in Enclose files, and how many were left to try again |
| `enclose file trusted` | That the code of projects opened from an Enclose file was trusted |
| `group shared` | Whether it was done, failed, offline, out of room or taken down; whether it was an update; how many projects; how many megabytes; how long it took |
| `share stopped` | Whether it had been taken down |
| `project deleted` | How many projects were deleted for good, how many of them were on this computer, and whether any were in a shared group |
| `project moved` | Whether it went into another group or a new one of its own |
| `project group renamed` | |
| `project hidden` | How many projects were hidden from the sidebar |
| `project shown` | How many hidden projects were shown on the sidebar again |
| `project group hidden` | How many projects the group had |
| `project located` | That a project whose folder was not found was pointed to where it is now |
| `change handed over` | Of a change the agent handed over to another project of the group: the agent, its model, the effort and the permissions |
| `message sent` | The agent, its model, the effort and the permissions; whether it began a conversation; how many notes on parts, quotes, parts called on by name and pictures went with it; whether it was about a reference scene, or written with a circuit board on screen |
| `model looked over` | The agent, its model, the effort and the permissions |
| `version begun` | The agent, its model, the effort and the permissions |
| `version made main` | |
| `version discarded` | |
| `versions cleared` | Of **Clear now** in the settings: how many saved copies of versions and how many turns that could be undone were cleared |
| `change turned back` | Whether it was undone or redone |
| `model saved` | Whether as CAD files or as drawings; for STL, OBJ or the web, which; and how many. For the web, how many tools went with it, and whether the folder or the page was opened |
| `assembly guide asked for` | The agent, its model, the effort and the permissions; whether it was of the whole model |
| `assembly guide written` | How many steps |
| `assembly guide opened` | |
| `assembly guide saved` | How many steps |
| `board saved` | Whether its Gerbers or its STEP file; whether from the board's card or PCB mode's download menu |
| `board made` | Of a board made in detail in the background: the agent, its model, the effort and the permissions; whether it was done, stopped or failed; how long it took, in minutes, and how long it was at each of its steps all told (placing its parts, connecting them, routing, checking), and how many times it went back to an earlier one; how many things the agent did, and how many times the board was built; whether it was made from a rough one, and whether it was finished; and how many parts, nets, connections, vias, layers of copper and pieces of artwork it has |
| `assembly guide removed` | |
| `firmware worked on` | Of a turn that worked on a project's firmware: how many times it was built, and how many of those failed; how many times its tests were run, its code checked, it was written to a board and the board listened to; and how many releases were made, drafts given up, changes to a board raised for you to decide, and firmware brought in |
| `firmware test run` | Of a test run on a board from the project map's Test card: whether it was Watch or one of the firmware's own |
| `firmware secret kept` | That a secret a firmware reads (a Wi-Fi password, a key) was given in the conversation and kept: never its name, nor what is in it |
| `firmware secret removed` | That one was taken away, from a firmware's card on the project map |
| `firmware secrets sent` | That a firmware's secrets were sent to the board plugged in: never which, nor what is in them |
| `firmware flag decided` | Of a change to a board the firmware raised: whether you had the board changed, had it got round in firmware, or left it |
| `feature used` | Which of these the view was put into: a section, the exploded view, parts shown alone, parts hidden, the blueprint, the assembly guides, a reference scene, a project's own tools, a circuit board in PCB mode, the inspiration board, or the project map; and in PCB mode, a board's technical view, its schematic, a layer of its copper under the top, or the hand it is shown on in 3D; and the Render look, or a material given to a part; the sounds being off, as the app starts or once they are turned off; the projects listed by when they were made, or in your own order, likewise; a project that was not on screen drawn off screen for its agent to see; and "Update all", where the app and its agents had newer versions at once. Each is counted once for a run of the app |
| `provider switched` | Which agent, and whether on or off |
| `provider updated` | Which agent, and what came of it: updated, the same as it was, failed, or not answering after |
| `update checked` | Of a look for a newer version asked for in the settings: whether one was found, and whether the look failed |
| `update fetched` | The version |
| `account signed in` | |
| `account signed out` | |
| `account deleted` | |
| `cloud restore` | How bringing projects back from Enclose Cloud went (done, stopped, out of reach or failed); how many projects, how many files, how many megabytes, and how long it took, in seconds |
| `cloud backup` | How a backup of the projects on Enclose Cloud went (done, stopped, out of reach, failed, or no room left); how many projects, how many files were sent, how many megabytes, and how long it took, in seconds |

With every event go the app's version, whether it is the installed app, your system
(macOS, its version, and the kind of processor), and the name made up for your
installation. PostHog keeps what it is sent in the United States. It sees the address an
event comes from, as any server does, and works out roughly where that is: a country and
a city.

## What is not

Nothing of a project: not its name, its files, or where it is kept. Nothing said in a
message or in an answer to one. Nothing of what a part, a group or a conversation is
called. A model is counted by its name only where it is one of its makers' (Claude's,
OpenAI's for Codex, xAI's for Grok, and for opencode its own and the big providers'):
one you wrote in yourself, or one from a config of your own, is counted as `custom`.

## Switching it off

Settings, General, Usage data. Switched off, nothing more is counted, and what was
waiting to be sent is not sent.

The name made up for your installation is in `analytics-id`, in
`~/Library/Application Support/Enclose`. Delete it, and the app makes up another the
next time it has something to send.
