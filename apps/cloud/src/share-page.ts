// The page a share's link opens (/p/<id>), for anybody: its model, drawn as the app draws
// it (apps/desktop/src/web/share-viewer.ts, built into public/viewer/), to turn round and
// pull apart, with each of its projects to pick; Add to Enclose (the app, by an
// enclose://add link, downloads it and opens it as a group of its own), its Enclose file
// to download where the app is not there, and a way to report it. Signed in, in the
// browser, it says as whom; nobody has to be to see it or have it.
//
// And the page the link in a report opens, to take a share down: it asks first, since
// a link may be opened by something that only looks (Slack, unfurling it).

import { SCHEME } from "./auth"
import { FOOTER, MARK, SITE, STYLE } from "./page"

/** Every release of the app, the newest first: where Linux's comes from. */
const RELEASES = "https://github.com/enclosedev/enclose/releases/latest"

const MORE = `
.actions { width: 100%; display: flex; flex-direction: column; gap: 10px; margin: 28px 0 0; }
a.button {
  display: flex; align-items: center; justify-content: center; height: 52px; border-radius: 999px;
  background: var(--fg); color: var(--bg); font-weight: 500; text-decoration: none; transition: opacity .2s;
}
a.button:hover { opacity: .82; }
a.button.second { background: var(--raised); color: var(--fg); }
a.quiet { padding: 8px; color: var(--muted); text-decoration: none; font-size: 16px; }
a.quiet:hover { color: var(--fg); }
textarea {
  width: 100%; min-height: 120px; padding: 16px 20px; border: 0; border-radius: 22px; resize: vertical;
  background: var(--raised); color: var(--fg); font: inherit; outline: none;
}
textarea::placeholder, input::placeholder { color: var(--faint); }
textarea:focus-visible { box-shadow: 0 0 0 2px var(--fg); }
#report-form { margin-top: 20px; }
`

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (one) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        one
      ]!
  )

function megabytes(bytes: number): string {
  const mb = bytes / 1024 ** 2
  return mb < 1
    ? "under 1 MB"
    : `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

function shell(nonce: string, title: string, body: string, script = "") {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escape(title)}</title>
<style nonce="${nonce}">${STYLE}${MORE}</style>
</head>
<body>
<main>
  ${MARK}
${body}
</main>
${FOOTER}${script ? `\n<script nonce="${nonce}">${script}</script>` : ""}
</body>
</html>`
}

/** A share's page, laid out round its model: the view takes the page, the rest sits over it. */
const VIEWING = `
:root { --view: #0a0a0a; --card: #171717; }
body { display: block; min-height: 100vh; background: var(--view); overflow: hidden; }
.top {
  position: fixed; top: 0; left: 0; right: 0; z-index: 2; display: flex; align-items: center;
  justify-content: space-between; gap: 16px; padding: 18px 22px; pointer-events: none;
}
.top > * { pointer-events: auto; }
.brand { display: flex; align-items: center; gap: 10px; color: var(--fg); text-decoration: none; font-weight: 500; font-size: 16px; }
.brand .mark { width: 26px; height: 26px; margin: 0; }
.account { display: flex; align-items: center; gap: 6px; font-size: 14px; color: var(--muted); letter-spacing: 0; }
.account strong { color: var(--fg); font-weight: 500; }
.pill {
  display: inline-flex; align-items: center; height: 34px; padding: 0 16px; border-radius: 999px;
  background: var(--raised); color: var(--fg); font: inherit; font-size: 14px; font-weight: 500;
  text-decoration: none; border: 0; cursor: pointer; transition: background .2s;
}
.pill:hover { background: #333; opacity: 1; }
.quiet-pill { background: none; color: var(--muted); padding: 0 10px; }
.quiet-pill:hover { background: none; color: var(--fg); }
.stage { position: fixed; inset: 0; }
#view { position: absolute; inset: 0; cursor: grab; }
#view:active { cursor: grabbing; }
.status {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  padding: 24px; color: var(--muted); font-size: 16px; text-align: center; pointer-events: none;
}
/* while its model loads: as the app's view has it (viewport.tsx, Waiting), the mark in a
   ring that fills from the top as the parts come, and under them what is being done */
.waiting {
  position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  pointer-events: none; user-select: none; animation: arrive .3s ease-out .3s both;
}
@keyframes arrive { from { opacity: 0; } to { opacity: 1; } }
.ring { position: relative; display: flex; align-items: center; justify-content: center; width: 80px; height: 80px; }
.ring svg.round-of { position: absolute; inset: 0; fill: none; stroke-width: 1.25; transform: rotate(-90deg); }
.ring svg.round-of.passing { animation: passing 1.3s linear infinite; }
@keyframes passing { from { transform: rotate(-90deg); } to { transform: rotate(270deg); } }
.ring .track { stroke: rgba(250,250,250,.1); }
.ring .done { stroke: var(--fg); transition: stroke-dashoffset .2s ease-out; }
.ring .mark { width: 40px; height: 40px; margin: 0; }
.waiting .said { margin-top: 24px; max-width: 28rem; padding: 0 24px; text-align: center; font-size: 20px; line-height: 1.3; }
.waiting .said b { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 700; }
.waiting .said span { color: rgba(250,250,250,.45); }
/* the view's buttons, as the app's are (apps/desktop/src/components/tools.tsx): round,
   glass, a thin icon each, and its name beside it under the pointer */
.tools { position: absolute; right: 22px; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; gap: 8px; }
.round {
  position: relative; display: flex; align-items: center; justify-content: center;
  width: 36px; height: 36px; padding: 0; border-radius: 999px; color: var(--fg);
  background: rgba(10,10,10,.6); box-shadow: 0 0 0 1px rgba(250,250,250,.1), 0 1px 2px rgba(0,0,0,.05);
  -webkit-backdrop-filter: blur(20px) saturate(1.3) brightness(.55); backdrop-filter: blur(20px) saturate(1.3) brightness(.55);
  transition: background-color .2s, color .2s;
}
.round:hover { opacity: 1; background: #262626; }
.round[aria-pressed="true"] { background: #e5e5e5; color: #171717; }
.round[aria-pressed="true"]:hover { background: rgba(229,229,229,.85); }
.round svg {
  width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.25px;
  stroke-linecap: round; stroke-linejoin: round;
}
.round::after {
  content: attr(data-label); position: absolute; right: calc(100% + 8px); top: 50%; transform: translateY(-50%);
  padding: 4px 9px; border-radius: 8px; background: #fafafa; color: #171717; font-size: 12px; font-weight: 500;
  letter-spacing: 0; white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity .15s;
}
.round:hover::after, .round:focus-visible::after { opacity: 1; }
/* the projects, a card each, as the app's sidebar has them */
.side {
  position: fixed; top: 72px; left: 22px; z-index: 2; width: 196px;
  display: flex; flex-direction: column; gap: 6px; max-height: calc(100vh - 300px); overflow: auto;
}
.unseen { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.side button.project {
  display: flex; flex-direction: column; align-items: stretch; width: 100%; height: auto;
  padding: 10px 12px; border-radius: 14px; text-align: left; font-size: 12px; line-height: 1.4;
  font-weight: 400; letter-spacing: 0; color: var(--fg);
  background: rgba(38,38,38,.45); box-shadow: inset 0 0 0 1px rgba(57,57,57,.35);
  -webkit-backdrop-filter: blur(20px) saturate(1.3) brightness(.55); backdrop-filter: blur(20px) saturate(1.3) brightness(.55);
  transition: background-color .2s, box-shadow .2s;
}
.side button.project:hover { opacity: 1; background: rgba(38,38,38,.65); }
.side button.project[aria-selected="true"] {
  background: rgba(38,38,38,.9); box-shadow: inset 0 0 0 1px #393939, 0 1px 2px rgba(0,0,0,.05);
}
.project .row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.project .name { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 500; }
.project .count { flex: none; color: rgba(161,161,161,.6); font-variant-numeric: tabular-nums; }
.project .said {
  min-height: 2.8em; color: var(--muted); overflow: hidden;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
}
/* what is done with it: at the foot, in the middle */
.foot { position: fixed; left: 50%; transform: translateX(-50%); bottom: 22px; z-index: 2; display: flex; flex-direction: column; gap: 8px; }
/* side by side, each as wide as the other */
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.pair .button { padding: 0 24px; white-space: nowrap; }
a.button, button.button {
  display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 46px; border-radius: 999px;
  background: var(--fg); color: var(--bg); font: inherit; font-weight: 500; font-size: 16px; text-decoration: none; transition: opacity .2s, background-color .2s;
}
a.button:hover, button.button:hover { opacity: .85; }
.button .size { color: rgba(10,10,10,.45); font-weight: 400; }
.button.second { background: rgba(38,38,38,.82); color: var(--fg); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
.button.second:hover, .button.second[aria-expanded="true"] { opacity: 1; background: rgba(51,51,51,.9); }
.fallen { margin: 0 0 2px; color: var(--muted); font-size: 13px; letter-spacing: 0; text-align: center; text-wrap: balance; }
/* the systems Enclose is had for, over the button that asks */
.get { position: relative; }
.systems { min-width: 220px; }
.systems {
  position: absolute; left: 0; right: 0; bottom: calc(100% + 8px); padding: 6px; border-radius: 20px;
  display: flex; flex-direction: column; background: rgba(23,23,23,.96); box-shadow: 0 0 0 1px var(--line), 0 12px 40px rgba(0,0,0,.5);
  -webkit-backdrop-filter: blur(20px); backdrop-filter: blur(20px);
}
.systems a {
  display: flex; align-items: baseline; justify-content: space-between; padding: 10px 14px; border-radius: 14px;
  color: var(--fg); font-size: 15px; font-weight: 500; letter-spacing: 0; text-decoration: none;
}
.systems a span { color: var(--faint); font-size: 13px; font-weight: 400; }
.systems a:hover, .systems a:focus-visible { background: var(--raised); outline: none; }
.report {
  position: fixed; left: 22px; bottom: 22px; z-index: 2; height: auto; padding: 6px 4px;
  background: none; color: var(--faint); font-size: 13px; font-weight: 400; letter-spacing: 0;
}
.report:hover { opacity: 1; color: var(--fg); }
.sheet {
  position: fixed; inset: 0; z-index: 3; display: flex; align-items: center; justify-content: center;
  padding: 22px; background: rgba(0,0,0,.6);
}
.sheet .card { width: 384px; max-width: 100%; padding: 26px 24px 18px; border-radius: 26px; background: var(--card); box-shadow: 0 0 0 1px var(--line); }
.sheet h2 { margin: 0; font-size: 17px; font-weight: 600; }
.sheet p { font-size: 15px; letter-spacing: 0; }
.sheet .bad { margin: 0; font-size: 14px; }
.sheet form { margin-top: 18px; gap: 8px; }
.sheet textarea {
  width: 100%; min-height: 110px; padding: 14px 18px; border: 0; border-radius: 18px; resize: vertical;
  background: var(--raised); color: var(--fg); font: inherit; font-size: 15px; outline: none;
}
.sheet input { height: 46px; font-size: 15px; text-align: left; padding: 0 18px; }
.sheet textarea:focus-visible { box-shadow: 0 0 0 2px var(--fg); }
.sheet .row { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
.sheet .row button { height: 40px; padding: 0 18px; font-size: 15px; }
.sheet .row .quiet { padding: 0 12px; }
@media (max-width: 720px) {
  .top { padding: 14px 16px; }
  .side {
    top: 60px; left: 0; right: 0; width: auto; max-height: none; padding: 0 16px;
    flex-direction: row; overflow-x: auto; scrollbar-width: none;
  }
  .side button.project { width: 196px; flex: none; }
  .foot { left: 16px; right: 16px; bottom: 40px; transform: none; }
  .pair .button { padding: 0 12px; font-size: 15px; }
  .report { left: 12px; bottom: 8px; }
  .tools { right: 16px; }
}
`

/** A share's page: its model to turn round, its projects, and the ways to have it. */
export function sharePage(
  nonce: string,
  share: {
    id: string
    name: string
    bytes: number
    projects: { name: string; model: string | null }[]
  }
): string {
  const { id, name, bytes, projects } = share
  const about =
    projects.length === 1
      ? `A project made with Enclose · ${megabytes(bytes)}`
      : `${projects.length} projects made with Enclose · ${megabytes(bytes)}`
  // its projects, each a card, as the app's sidebar has them
  const cards = projects
    .map(
      (project, index) =>
        `<button type="button" class="project" role="tab" data-index="${index}" data-model="${project.model ? escape(project.model) : ""}" aria-selected="${index === 0}"><span class="row"><span class="name">${escape(project.name)}</span><span class="count"></span></span><span class="said">${project.model ? "" : "No model yet"}</span></button>`
    )
    .join("\n  ")
  // (the group's name, for whatever reads the page out: its cards say it otherwise)
  const heading = `<h1 class="unseen">${escape(name)}</h1>\n  `
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="description" content="${escape(about)}">
<meta property="og:title" content="${escape(name)}">
<meta property="og:description" content="${escape(about)}">
<meta property="og:site_name" content="Enclose">
<title>${escape(name)} · Enclose</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(MARK.replace('class="mark"', 'xmlns="http://www.w3.org/2000/svg" color="#fafafa"'))}">
<style nonce="${nonce}">${STYLE}${VIEWING}</style>
</head>
<body>
<header class="top">
  <a class="brand" href="${SITE}">${MARK}Enclose</a>
  <div class="account">
    <a id="sign-in" class="pill quiet-pill" href="/sign-in?then=${encodeURIComponent(`/p/${id}`)}">Sign in</a>
    <span id="signed-in" hidden>Signed in as <strong id="who"></strong></span>
    <button id="sign-out" class="pill quiet-pill" type="button" hidden>Sign out</button>
  </div>
</header>
<div class="stage">
  <div id="view"></div>
  <p id="status" class="status" role="status" hidden></p>
  <div id="waiting" class="waiting">
    <div id="ring" class="ring" role="progressbar" aria-label="Opening" aria-valuemin="0" aria-valuemax="100">
      <svg class="round-of passing" viewBox="0 0 80 80" aria-hidden="true"><circle class="track" cx="40" cy="40" r="39.375"/><circle id="done" class="done" cx="40" cy="40" r="39.375" pathLength="1" stroke-dasharray="1" stroke-dashoffset="0.75"/></svg>
      ${MARK}
    </div>
    <div class="said"><b id="opening"></b><span id="loading">Loading the model</span></div>
  </div>
  <div class="tools">
    <button id="explode" class="round" type="button" aria-pressed="false" aria-label="Explode" data-label="Explode" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 12H8"/><path d="M12 16v6"/><path d="M12 2v6"/><path d="M16 12h-2"/><path d="M22 12h-2"/><path d="M4 12H2"/><path d="m9 19 3 3 3-3"/><path d="m9 5 3-3 3 3"/></svg></button>
    <button id="home" class="round" type="button" aria-label="Reset view" data-label="Reset view" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/></svg></button>
  </div>
</div>
<nav id="side" class="side" role="tablist" aria-label="${escape(name)}">
  ${heading}${cards}
</nav>
<div id="foot" class="foot">
  <p id="fallen" class="fallen" role="status" hidden>Downloading its Enclose file. Open it in Enclose to add it.</p>
  <div class="pair">
  <a id="add" class="button" href="${SCHEME}://add/${id}" data-file="/p/${id}/download">Add to Enclose <span class="size">${megabytes(bytes)}</span></a>
  <div class="get">
    <div id="systems" class="systems" role="menu" hidden>
      <a role="menuitem" href="${SITE}/download">Mac <span>Apple silicon</span></a>
      <a role="menuitem" href="${SITE}/download/intel">Mac <span>Intel</span></a>
      <a role="menuitem" href="${RELEASES}">Linux <span>AppImage</span></a>
    </div>
    <button id="get" class="button second" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="systems">Download Enclose</button>
  </div>
  </div>
</div>
<button id="report" class="report" type="button">Report</button>
<div id="reporting" class="sheet" hidden>
  <div class="card" role="dialog" aria-modal="true" aria-labelledby="report-title">
    <section id="asking">
      <h2 id="report-title">Report ${escape(name)}</h2>
      <p>Tell us what's wrong with it. We'll look into it.</p>
      <form id="report-form">
        <textarea id="reason" required maxlength="1000" placeholder="What's wrong with it"></textarea>
        <input id="contact" type="email" maxlength="200" autocomplete="email" placeholder="Your email (optional)">
        <p id="trouble" class="bad" role="alert"></p>
        <div class="row">
          <button id="cancel" class="quiet" type="button">Cancel</button>
          <button id="send" type="submit">Send report</button>
        </div>
      </form>
    </section>
    <section id="reported" hidden>
      <h2>Thanks for telling us</h2>
      <p>We'll look into it.</p>
      <div class="row"><button id="done" type="button">Done</button></div>
    </section>
  </div>
</div>
<script nonce="${nonce}" src="/viewer/share-viewer.js"></script>
<script nonce="${nonce}">
const ID = ${JSON.stringify(id)}
const $ = (id) => document.getElementById(id)

// the model, of the project picked: one at a time
let shown = null
let asked = 0
let exploded = false
// in the middle of what is left of the view, as the model is: beside the cards, over the buttons
const shift = () => (innerWidth > 720 ? $("side").getBoundingClientRect().right / 2 : 0)
const lift = () => (innerWidth > 720 ? (innerHeight - $("foot").getBoundingClientRect().top) / 2 : 0)
const centred = (element) => { element.style.transform = "translate(" + shift() + "px, " + -lift() + "px)" }
function say(text) {
  $("waiting").hidden = true
  $("status").textContent = text
  $("status").hidden = !text
  centred($("status"))
}
/** How far along its model is: 0 to 1, or null while there is no telling. */
function waiting(name, done, total) {
  $("status").hidden = true
  $("waiting").hidden = false
  centred($("waiting"))
  $("opening").textContent = "Opening " + name
  $("loading").textContent = total > 0 ? "Loading " + done + " of " + total + " parts" : "Loading the model"
  const progress = total > 0 ? done / total : null
  const ring = document.querySelector(".round-of")
  ring.classList.toggle("passing", progress === null)
  $("done").setAttribute("stroke-dashoffset", String(progress === null ? 0.75 : 1 - Math.max(0.02, progress)))
  if (progress === null) $("ring").removeAttribute("aria-valuenow")
  else $("ring").setAttribute("aria-valuenow", String(Math.round(progress * 100)))
}
async function view(index, model, name) {
  const mine = ++asked
  if (shown) { shown.dispose(); shown = null }
  $("explode").hidden = $("home").hidden = true
  exploded = false
  $("explode").setAttribute("aria-pressed", "false")
  if (!model) return say("Its model hasn't been built yet. Add it to Enclose to build it.")
  if (!window.EncloseViewer || !EncloseViewer.canDraw()) return say("This browser can't show the model. Add it to Enclose to see it.")
  waiting(name, 0, 0)
  try {
    const made = await EncloseViewer.show($("view"), {
      base: "/p/" + ID + "/view/" + index + "/",
      model,
      // (beside the panel, where it is laid over the view, and not behind it)
      shift,
      lift,
      onProgress: (done, total) => { if (mine === asked) waiting(name, done, total) },
    })
    if (mine !== asked) return made.dispose()
    shown = made
    say("")
    $("explode").hidden = $("home").hidden = false
  } catch {
    if (mine === asked) say("Couldn't load the model. Try again in a moment.")
  }
}
for (const tab of document.querySelectorAll("[role=tab]")) tab.addEventListener("click", () => {
  for (const other of document.querySelectorAll("[role=tab]")) other.setAttribute("aria-selected", String(other === tab))
  view(Number(tab.dataset.index), tab.dataset.model, tab.querySelector(".name").textContent)
})
$("explode").addEventListener("click", () => {
  exploded = !exploded
  if (shown) shown.apart(exploded ? 1 : 0)
  $("explode").setAttribute("aria-pressed", String(exploded))
})
$("home").addEventListener("click", () => { if (shown) shown.home() })
// what each card says of its model, as the app's says of its conversation: how many
// parts, and its groups
for (const card of document.querySelectorAll("[role=tab]")) {
  if (!card.dataset.model) continue
  fetch("/p/" + ID + "/view/" + card.dataset.index + "/" + card.dataset.model)
    .then((response) => (response.ok ? response.json() : null))
    .then((model) => {
      if (!model || !Array.isArray(model.parts)) return
      const count = model.parts.length
      card.querySelector(".count").textContent = count + (count === 1 ? " part" : " parts")
      const groups = (Array.isArray(model.groups) ? model.groups : Array.isArray(model.layers) ? model.layers : [])
        // (named as the app names them: by their label, or else their id, titled)
        .map((group) => (group && (group.label || (typeof group.id === "string" ? group.id.charAt(0).toUpperCase() + group.id.slice(1).replaceAll("_", " ") : ""))) || "")
        .filter(Boolean)
      card.querySelector(".said").textContent = groups.join(", ")
    })
    .catch(() => {})
}
const first = document.querySelector("[role=tab]")
view(0, first ? first.dataset.model : "", first ? first.querySelector(".name").textContent : "")

// who is signed in, in this browser: said, and nothing more is asked of anybody
fetch("/api/auth/get-session", { cache: "no-store" })
  .then((response) => (response.ok ? response.json() : null))
  .then((data) => {
    if (!data || !data.user) return
    $("who").textContent = data.user.email
    $("sign-in").hidden = true
    $("signed-in").hidden = $("sign-out").hidden = false
  })
  .catch(() => {})
$("sign-out").addEventListener("click", async () => {
  try {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
  } finally {
    location.reload()
  }
})

// Add to Enclose: the app, by its link. Where nothing takes the link (no Enclose here,
// or one too old to know it), the page is still in front a moment later: its Enclose
// file comes instead, to open in Enclose. (A browser doesn't say whether the app came;
// the page losing the eye is taken to say so.)
$("add").addEventListener("click", (event) => {
  event.preventDefault()
  const add = event.currentTarget
  let left = false
  const away = () => { left = true }
  window.addEventListener("blur", away)
  document.addEventListener("visibilitychange", away)
  location.href = add.href
  setTimeout(() => {
    window.removeEventListener("blur", away)
    document.removeEventListener("visibilitychange", away)
    if (left || document.hidden) return
    $("fallen").hidden = false
    location.href = add.dataset.file
  }, 2500)
})

// Download Enclose: for which system
const systems = (open) => {
  $("systems").hidden = !open
  $("get").setAttribute("aria-expanded", String(open))
}
$("get").addEventListener("click", (event) => {
  event.stopPropagation()
  systems($("systems").hidden)
})
document.addEventListener("click", (event) => { if (!$("systems").contains(event.target)) systems(false) })
document.addEventListener("keydown", (event) => { if (event.key === "Escape") systems(false) })

// reporting it
const reporting = (open) => {
  $("reporting").hidden = !open
  $("asking").hidden = false
  $("reported").hidden = true
  $("trouble").textContent = ""
  if (open) $("reason").focus()
}
$("report").addEventListener("click", () => reporting(true))
$("cancel").addEventListener("click", () => reporting(false))
$("done").addEventListener("click", () => reporting(false))
$("reporting").addEventListener("click", (event) => { if (event.target === $("reporting")) reporting(false) })
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !$("reporting").hidden) reporting(false) })
$("report-form").addEventListener("submit", async (event) => {
  event.preventDefault()
  $("send").disabled = true
  $("trouble").textContent = ""
  try {
    const response = await fetch("/p/" + ID + "/report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: $("reason").value, contact: $("contact").value }),
    })
    if (!response.ok) throw new Error()
    $("asking").hidden = true
    $("reported").hidden = false
    $("done").focus()
  } catch {
    $("trouble").textContent = "Couldn't send it. Try again in a moment."
  } finally {
    $("send").disabled = false
  }
})
</script>
</body>
</html>`
}

/** Where nothing is shared, or what was is taken down. */
export function goneSharePage(nonce: string, takenDown: boolean): string {
  return shell(
    nonce,
    "Enclose",
    takenDown
      ? `  <h1>This was taken down</h1>
  <p>It's no longer shared.</p>`
      : `  <h1>Nothing is shared here</h1>
  <p>Its link may be mistyped, or it's no longer shared.</p>`
  )
}

/** Asking, before a share is taken down from a report's link. */
export function takeDownPage(
  nonce: string,
  share: { id: string; name: string; takenDown: boolean },
  key: string
): string {
  if (share.takenDown) return goneSharePage(nonce, true)
  return shell(
    nonce,
    "Take it down · Enclose",
    `  <section id="asking">
    <h1>Take down ${escape(share.name)}?</h1>
    <p>Its page will say it was taken down, and its files will be deleted. It can't be shared again.</p>
    <div class="actions">
      <button id="down" type="button">Take it down</button>
      <a class="quiet" href="/p/${share.id}">See it first</a>
    </div>
  </section>
  <section id="done" hidden>
    <h1>Taken down</h1>
    <p>It's no longer shared.</p>
  </section>
  <p id="trouble" class="bad" role="alert"></p>`,
    `
document.getElementById("down").addEventListener("click", async (event) => {
  event.target.disabled = true
  try {
    const response = await fetch(${JSON.stringify(`/p/${share.id}/take-down?key=${key}`)}, { method: "POST" })
    if (!response.ok) throw new Error()
    document.getElementById("asking").hidden = true
    document.getElementById("done").hidden = false
  } catch {
    document.getElementById("trouble").textContent = "Couldn't take it down. Try again."
    event.target.disabled = false
  }
})
`
  )
}
