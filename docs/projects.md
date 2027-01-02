# Projects

A project is a folder, kept with the others of its group in an
[Enclose file](#enclose-files): `Sound speaker.enclose`, in `~/Documents/Enclose` unless
the settings say elsewhere. Drop a folder on the window, or use the + under the project
cards to open one (Cmd+O), and it is copied into an Enclose file of its own, the folder
itself left as it was; or start a new project (Cmd+N). An Enclose file from someone
else opens the same way. STEP, STL and OBJ files can be
dropped and opened the same way: see [Starting from CAD files](#starting-from-cad-files).

The cards are listed by group, under a heading for each (see [Groups](#groups)): the
group you last sent a message in at the top, under any that are pinned. A group made since
then counts from when it was made, so a new project comes in at the top. To list them by
when they were made instead, the newest first, set Settings, General, Project order to
**Created**. Or drag a group, by its heading or any of its cards, up or down the list to
put the groups in your own order: Project order is then **Manual**, and a new project
comes in at the top until you drag it somewhere else. Pinned groups stay above the rest
in every order, and are dragged among themselves; Esc puts a group being dragged back.
With more of them than the window has
room for, the cards scroll and the + stays where it can be reached, over the settings
button.

## Groups

Projects that are parts of one thing, such as a speaker and the mic that comes with it,
are kept together in a group: each is still a project of its own, with its own folder,
conversations, versions and circuit boards, and the group is only how the app lists and
thinks of them. No folder is moved.

Every project is in a group. A new project from the + at the foot of the list starts a
group of its own, called **New Project** until the project has a name: the first name the
project is given, by you or by its model, becomes the group's too, and after that the two
are renamed on their own. A project the agent starts from a conversation goes in the
group of the project it was started from.

- **Rename** a group by clicking its name, over its cards. The same box has **Hide
  group**, which hides all of its projects from the sidebar at once.
- The **+** beside it starts a new project in that group.
- The **pin** beside that pins the whole group to the top of the list. Pinned groups are
  listed in the order they were pinned, the one pinned last at the top; pressed again, the
  group goes back to its place among the others.
- Right-click a project's card for **Move to group**: another group, or a new one of its
  own. A group left with nothing in it is gone.

The agent at work on any project of a group is told of the others: what each is called,
where its folder is, what its model is and which circuit boards it has. When you speak of
one of them ("the mic"), it looks in that project's folder without being told where it
is, and before a change that bears on another (a connector and its mate, a board and the
case it goes in) it reads what that one has, to make the change fit. It reads the other
projects' files, and never changes them: where a change here needs one there, it hands it
over. Once its turn is over, what it wrote is said in that project's latest conversation,
marked as coming from this project, and the agent there makes the change, in that
project's own history. Where that conversation is busy, it waits its turn. This
conversation says it was handed over.

How two projects of a group connect, the agent writes down in a line, in
`enclose.links.json` in the folder of the project it is at work on: the
[project map](working-with-the-agent.md#the-project-map) shows the group with them joined
by it.

## New projects

A new project is given a stand-in name to begin with ("Quiet heron") and a folder to
match, `2026-10-05-2336-quiet-heron`, which is when it was made and then the name in
lower case with dashes. It is in an Enclose file of its own, `New Project.enclose`, until
it has a name. Once something has been made in it and the agent has finished, the project
takes the name of its model, and so do its folder and its group's Enclose file:
`Pill box.enclose`, with `2026-10-05-2336-pill-box` in it.

## Renaming a project

Right-click a project's card for **Rename**, and write over its name where it is
on the card: Enter, or a click anywhere else, keeps what is written, and Esc leaves the
name as it was. It is the project that is renamed, in the app: what its card says, and
what the agent is told it is called. Its folder keeps the name it has. A project that still
goes by its stand-in keeps the name you give it, and no longer takes its model's.

## Recoloring a project

A project keeps its own copy of the app's exporter, so a project made before the app
changed how it draws a model goes on being drawn the old way: one made before circuit
boards were drawn in green, for one. Right-click its card for **Recolor**, and
the agent brings it up to date, in the conversation its panel shows: it copies the app's
exporter in again, takes out the colours that now go against the app's (green on
anything that is not a board), builds the model again and checks it. Nothing else about
the model is changed. See [How a model is drawn](view.md#colours).

## Hiding and deleting a project

The crossed-out eye on a card, or **Hide project** in its right-click menu, hides the
project from the sidebar. Nothing else about it changes: its folder, its conversations
and versions, its backup and its group's share page all stay as they were, and it goes
on being backed up. Show it again from **Settings, Account, Projects**, with the eye
beside it (or beside its group, for all of the group), or by opening its folder again.
The folder beside the eye shows its group's Enclose file in Finder. Each time something is
hidden, a note at the foot of the view says where to show it again, with **Undo**; it goes
by itself after a few seconds.

To be rid of a project for good, press the bin beside it in **Settings, Account,
Projects** (or beside its group's name, for all of the group). The box that opens lists what goes, each with a box to tick, and
**Delete project** works only once every one is ticked: its folder is moved to the
Trash (a whole group's Enclose file, for all of the group), its conversations and the secrets kept for its firmware are deleted, its backup
is deleted from Enclose Cloud, and it is taken off its group's share page (published
again without it), or the page is taken down where it was the last of the group. A
project on Enclose Cloud that is not on this computer can be deleted from there the same
way.

A project whose folder is not where it was, on a drive that is not plugged in say, or
moved or deleted, stays on the list, dimmed, after the others, and says **Folder not
found · Locate…**; where it was is on the pointer. Click it to say where the folder is
now, and the project goes on from a copy of it in its group's Enclose file. Its conversations and all else the app kept of
it are kept as they were: put the folder back where it was, or open it again from
there, and it is the same project, with them. The app looks again each time its window
is turned to. Its eye hides it like any other.

## History and backup

Every project the app makes keeps its history in git, and so does a folder you open
that was not a git repository already, nor inside one. A folder that was one, or is in
one, is yours, kept your own way, and the app commits nothing in it. The app remembers
which repositories it set up itself, and goes by that alone: a folder that comes with a
repository the app made somewhere else (sent by somebody, say) is theirs, and is not
committed to. Nor does the app's git run anything a repository names of its
own, its hooks or a filter of its own: a repository whose config names a filter, other
than Git LFS's, has nothing committed in it.

After each turn of the agent's, and each Cmd+Z, the app commits what the folder holds. A
turn's commit says what it changed, as a change log written by Claude Code's quickest
model, whichever agent answered, from what was asked, what the agent said and the files that changed ("Added: a
circuit board and a USB-C socket", "Changed: …", "Fixed: …", "Removed: …"); where that
cannot be had, it says what was asked. Colours you give parts go in too, a few seconds
after the last of them ("Recolored parts by hand"), or with the turn the agent is at. Each
conversation that has [its own version](working-with-the-agent.md#versions) of the project
has a branch of its own: the [main version](working-with-the-agent.md#the-main-version)'s
is `main`, and each other's `version/<what it began with>`, from where the project was
when it began. A commit goes on the branch of the
conversation whose version the folder holds: turning to another waits for the commit of
the turn that just ended. With versions off, everything is on `main`. What the build writes
(`build/`), a Python of the project's own, Python's caches, PlatformIO's own folder
(`.pio/`) and `.env` files are left out, in `.gitignore`; a file of 50 MB or more is kept with Git LFS. A folder too big to
have [versions](working-with-the-agent.md#versions) has no history kept either. The app brings its own git,
with Git LFS, so nothing has to be installed for it.

To have your projects backed up off this computer, sign in to an Enclose account and back
them up on Enclose Cloud, from [Settings, Account](settings.md). A lock git left behind in the middle of a commit (the app
quit, or the machine going off), which would have every commit after it fail, is taken
away once it is ten minutes old.

The agent is told that the app does this, and leaves git alone unless you ask it otherwise.

## Starting from nothing

A project can be an empty folder. It opens as any project does, in the viewer, with the
empty ground where the model will be, turning slowly, and the conversation open beside
it. Say what you want made and the agent sets it up: it copies the app's exporter,
[`kit/enclose.py`](../kit/enclose.py), into the folder, writes a `model.py` that builds
the parts with [build123d](https://build123d.readthedocs.io) and hands them to it, and
runs it. It is told to make the thing in stages: the main body first, built and looked
at, then what goes in it or on it, and the finish last, so that you see it come
together and not only the end of it. Until the first of those is built a box stands on
the ground, seen through and another shape every few seconds, for the model that is
being made. The exporter writes the
meshes, the edges, a STEP file of each part and the manifest, and the model comes up in
that box as soon as it has (see
[What the agent has just made](working-with-the-agent.md#what-the-agent-has-just-made)).
The build runs with the
`python3` a terminal would, where that has build123d, and otherwise with the Python the
app makes of its own (see [Install](install.md#what-it-needs)), which it puts first on
the `PATH` of the build and of the agent.

## Starting from an example

With no projects yet, the window says how one is started and, beside that, shows the
app's examples in a row that scrolls along, each with its picture and how much there is
to download. Click one and a project is made of it where new projects go, yours to
change.

| Example | What it is |
|---|---|
| [Table clock](../examples/clock) | An electric clock in a drum case on a stand, its hands turned by a stepper motor and [its circuit board](working-with-the-agent.md#circuit-boards) behind it, with [a tool that sets it and runs it](project-tools.md#examples) |
| [Robot arm](../examples/arm) | The SO-101, an open-source arm, read from its makers' own CAD file, with [a tool that steers it](project-tools.md#examples) |
| [Clip lamp](../examples/lamp) | A clip lamp on a wall shelf, with its wire |
| [Counter stool](../examples/stool) | A counter stool, drawn to the sizes it is sold by, [to see beside a person](reference-scenes.md#an-example) |

The examples are not in the app, to keep it small. Each is
fetched when it is asked for, taken for the example only if it has the size and the
SHA-256 the app was made to expect, and unpacked. Run from a checkout, the app has the
examples in [`examples/`](../examples), at the top of the repository, and copies one
from there instead.
[How they are packed](development.md#the-examples) is with the notes on working on the
app.

## Enclose files

Each group is one Enclose file, called as the group is: `Sound speaker.enclose`, with
the speaker, its mic and its cable clip in it, in `~/Documents/Enclose` unless the
settings say elsewhere. On a Mac, Finder shows it as one file, an Enclose Project, which
opens in Enclose; right-click it for **Show Package Contents** to see the projects'
folders. On Linux it is a folder called that way. Right-click a project's card for **Show
in Finder** to find its group's.

The app keeps them as the groups are. Rename a group and its file is renamed; move a
project to another group and its folder moves into that group's file; delete a whole
group in Settings, Account, and its file goes to the Trash. A folder is never moved while
an agent is at work in its group: that waits until the work is done.

To send a group to someone, [share it](#sharing-a-group) from the app: what goes is the
projects as they stand, without their history, `.env` files or agents' settings (see
below). Or send its file as it is, dragged from Finder to Mail or AirDrop: that is
everything in the projects' folders, history and all.

Double-click one, drop it on the window or on the app's icon, or open it with Cmd+O, and
each of its projects is made again where new projects go, together in a new Enclose file
of their own, with their models built as they were and the links between them on the
[project map](working-with-the-agent.md#the-project-map). What was opened is left as it
was, and opening it again makes another copy. One of your own groups' files, opened,
turns to that group.

What comes in is each project as it stands: its files and its models, its circuit boards
and its firmware with their releases. What stays out is what was the sender's own, or
can be made again: its history, the Pythons made in it, what PlatformIO and npm fetch
and build (`.pio`, `node_modules`), `.env` files, and links to anywhere else. So does
whatever an agent takes for instructions or settings of the folder's own, wherever it is
in it: `CLAUDE.md`, `AGENTS.md`, `GROK.md`, `.mcp.json`, `opencode.json`, and the
`.claude`, `.codex`, `.grok`, `.opencode` and `.agents` folders, so that nobody can tell
your agent what to do by way of one.

An Enclose file can be anybody's, so its projects open to be looked at, and nothing of
them runs until you trust them. A line at the foot of the view says **File created by
another user**, with **Learn more**, which says why in plain words, and **Trust
project**. The first message you send, the first assembly guide you ask for, or the
first test of its firmware you run on a board asks first too, since building a project
runs its code on your computer: its model, its circuit boards and its firmware. Trusting
one project trusts the others that came with it. Until then no agent works in it, and
its build is not tried again as the app opens.

Inside, it is a folder for each project and an `enclose-file.json` that says what group
it is and which folder holds each one
([`electron/packages.ts`](../apps/desktop/electron/packages.ts)). A share page's
download is the same packed into one file, a tar archive squeezed with Brotli, as the
examples are ([`electron/enclose-file.ts`](../apps/desktop/electron/enclose-file.ts)),
and opens the same way.

The projects from before there were Enclose files are put in them the first time the
app opens after it is updated, with a window that says **Porting your projects** until
it is done. Those in `~/Documents/Enclose` are moved in. Those opened from anywhere else
are copied in, and the folders they were in are left as they were.

## Sharing a group

A group can also be shared on Enclose Cloud, as a page with a link of its own
(`enclose.cloud/p/…`): the share button by its name, over its cards, or right-click
any of its cards for **Share group** (**Share**, for a project on its own). The button
stays lit while the group is shared. It asks first, since anybody with the link can then look at
its models and add it to Enclose, then sends it and copies the link. Signed out, it
signs in first. What is shared is what its Enclose file holds, left out the same way, and
the files its page draws the models from. It counts toward the account's storage.

The page shows the group's models as the view draws them in Solid, in the dark look, to
turn round, zoom and explode, with each of its projects to pick
([`src/web/share-viewer.ts`](../apps/desktop/src/web/share-viewer.ts), the app's own
code for reading, colouring and lighting a model). It has **Add to Enclose**, which
opens the app (an `enclose://add/…` link) and adds the group as an Enclose file is
opened: in a group of its own, untrusted until you trust it. Without the app, the page
downloads the Enclose file instead. Nobody needs an account to see it or have it;
signed in, in the browser, the page says as whom. Each time a group is downloaded, either
way, the server keeps when (nothing of who), for Enclose to count its downloads by.

To lead people to it from a website or a README, **Copy button**, at the end of the link in its
dialog, copies the code for an **Add to Enclose** button: the server's badge (`enclose.cloud/badge.svg`, black,
or `badge-light.svg`, white) as an image linked to the page. The badges are drawn
paths, the logo and the label outlined in Inter, so they look the same everywhere and
need no font.

The link stays the same as the group changes: **Shared** on its cards' menu has it to
copy (click it) or open, **Update** to share the projects as they are now, and **Stop
sharing**, after which the link says nothing is shared there (sharing it again gives a
new one). A page can be reported by anybody who has it; one taken down after a report
says so, and the group cannot be shared again
([`electron/share.ts`](../apps/desktop/electron/share.ts),
[`apps/cloud/src/share.ts`](../apps/cloud/src/share.ts)).

## Starting from CAD files

Open a STEP file (`.step`, `.stp`), a mesh (`.stl`, `.obj`), several at once, or a
folder that has some in it, and the app makes a project of them. It does not work in the folder they came from,
which could be laid out any way at all: it copies the files into a new folder beside its
other projects, named for the file or the folder, and sets that up the way its own
projects are. The copies go in `source/`; a `model.py` reads every body in them as a
part with `read_step` (or `read_files`, where there are meshes), from the same
[`kit/enclose.py`](../kit/enclose.py); and the build runs by itself, so the model is on
screen a few seconds later.

A file that is an assembly gives a part for each component, and a component that is
several solids (how Shapr3D exports its bodies) gives a part for each, under the names
the file has for them. From there it is a project like any other: ask the agent for a
change and it edits `model.py`. What was opened is left as it was.

### Meshes

An STL or OBJ file is only triangles. Each body in one that closes on itself is made a
solid as it is read, so it can be cut into, added to and cut in two like any other part;
its flat faces are whole faces again. An OBJ file's objects, an STL file's solids, and
pieces that do not touch the rest are parts of their own. A mesh says nothing of its
units: it is taken to be in millimetres, unless the whole of it is less than one across,
when it is taken to be in metres, as 3D programs write it.

What was curved in it stays a run of flat faces, though, and nothing of it is a size any
more: a hole cannot be made wider, nor an edge rounded. So beside the conversation the
app offers to **Rebuild as editable design**. The agent then builds each part again with
build123d, as its designer would have drawn it: it measures the mesh, takes its sizes
from that, checks the new part against the mesh, and puts it in the mesh's place. From
then on its sizes are in `model.py`, to be changed like any other project's. A scan or
a sculpted figure is no shape a designer drew, and is left a mesh. **Keep the mesh**
puts the offer away for that project.

A part made of a mesh is drawn smooth where its triangles meet at a slight angle, and
with an edge where they meet at more. It is in no STEP file, where its many faces would
come to hundreds of megabytes: it is saved as STL or OBJ (see
[Saving the model](parts.md#saving-the-model)).

A folder that already holds a model the app can show, or an `enclose.json`, is a project
as it stands and is opened where it is. So is a folder with no CAD file in it.

The build needs a Python with build123d. Where the app is still making its own, the
files wait for it, and the view says so; where it could not make one (with no connection,
say), the project is still made, with the files in it, and says why: ask the agent to set it
up and it makes a virtual environment in the folder.

### The agent looks the model over

While the files are read and the model is made, the middle of the view says how far
along it is, under the mark, with a bar that fills as it goes. Then the agent looks the model over, while a
light goes across all of its parts and the camera goes slowly round it, from a little
further back than a model opens at; when the agent is through, the view comes in to the
model again.

The app draws it pictures of the model (put together, from the other side, pulled apart,
and each part by itself) and it says what it takes the thing to be, and names and groups
the parts, keeping the names the files gave where they are good ones. That is a
conversation of the project's, begun by the app, and it ends with what the agent made of
the model and what it was unsure of.

It names the project as well, which until then goes by what the file was called, or the
folder the files were in. It keeps what in that is the thing's name and leaves out the
rest: a project made of `cloque-v4.step` is called Cloque. Where the file's name says
nothing of the thing, it is named for what it is. That is the model's title too. The
folder keeps the name it was made under, and a name you gave the project yourself
[meanwhile](#renaming-a-project) stands.

For this one turn the agent has none of its own tools: it can look at the view,
and name the project and name and group the parts, which the app writes into `model.py`
and builds. It can change nothing else. It can be stopped, and the settings can turn it
off (General, Opened files); with no agent on the machine it waits until there is one.

## The model manifest

The app looks in the folder for a model manifest: a JSON file listing the parts, the
mesh file of each, and the groups they are listed under. A part is any separate
component: a thing made, bought or fitted on its own. The manifest and its files are
build output; the project's own script writes them. When the manifest is rewritten, the
view reloads and keeps your camera where it was. While the agent is at work the view can
show a draft of it as well, which the app builds by itself as the agent writes the script
(see [Working with the agent](working-with-the-agent.md#what-the-agent-has-just-made)). `enclose.py`
writes that to the folder the app names in `ENCLOSE_DRAFT`, in place of `build/`.

The manifest format is in
[`manifest-format.ts`](../apps/desktop/shared/manifest-format.ts). A `enclose.json` at
the top of the project can say where the manifest is and how to build:

```json
{ "model": "viewer/public/model/report.json", "build": "python3 make_enclosure.py" }
```

Without it, the nearest file named `enclose.model.json`, `report.json` or `model.json`
that lists parts is used.
