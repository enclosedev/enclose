// The page a share's link opens (/p/<id>), for anybody: what is shared, Add to Enclose
// (the app, by an enclose://add link, downloads it and opens it as a group of its own),
// its Enclose file to download where the app is not there, and a way to report it. The
// model itself is to be shown here too, as the app draws it (to come).
//
// And the page the link in a report opens, to take a share down: it asks first, since
// a link may be opened by something that only looks (Slack, unfurling it).

import { SCHEME } from "./auth"
import { FOOTER, MARK, SITE, STYLE } from "./page"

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

/** A share's page: its group, its projects, and the ways to have it. */
export function sharePage(
  nonce: string,
  share: { id: string; name: string; bytes: number; projects: string[] }
): string {
  const { id, name, bytes, projects } = share
  const listed =
    projects.length === 1 && projects[0] === name
      ? "A project made with Enclose."
      : `${projects.length === 1 ? "A project" : `${projects.length} projects`} made with Enclose: ${projects.map(escape).join(", ")}.`
  return shell(
    nonce,
    `${name} · Enclose`,
    `  <section id="shown">
    <h1>${escape(name)}</h1>
    <p>${listed}</p>
    <div class="actions">
      <a class="button" href="${SCHEME}://add/${id}">Add to Enclose</a>
      <a class="button second" href="/p/${id}/download">Download Enclose file (${megabytes(bytes)})</a>
      <a class="quiet" href="${SITE}">Don't have Enclose? Get it</a>
    </div>
    <a class="quiet" href="#" id="report">Report</a>
  </section>
  <section id="reporting" hidden>
    <h1>Report ${escape(name)}</h1>
    <p>Tell us what's wrong with it. We'll look into it.</p>
    <form id="report-form">
      <textarea id="reason" required maxlength="1000" placeholder="What's wrong with it"></textarea>
      <input id="contact" type="email" maxlength="200" autocomplete="email" placeholder="Your email (optional)">
      <button id="send" type="submit">Send report</button>
      <button id="cancel" class="quiet" type="button">Cancel</button>
    </form>
  </section>
  <section id="reported" hidden>
    <h1>Thanks for telling us</h1>
    <p>We'll look into it.</p>
  </section>
  <p id="trouble" class="bad" role="alert"></p>`,
    `
const $ = (id) => document.getElementById(id)
const show = (id) => { for (const one of ["shown", "reporting", "reported"]) $(one).hidden = one !== id }
$("report").addEventListener("click", (event) => { event.preventDefault(); show("reporting"); $("reason").focus() })
$("cancel").addEventListener("click", () => { $("trouble").textContent = ""; show("shown") })
$("report-form").addEventListener("submit", async (event) => {
  event.preventDefault()
  $("send").disabled = true
  $("trouble").textContent = ""
  try {
    const response = await fetch(${JSON.stringify(`/p/${id}/report`)}, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: $("reason").value, contact: $("contact").value }),
    })
    if (!response.ok) throw new Error()
    show("reported")
  } catch {
    $("trouble").textContent = "Couldn't send it. Try again in a moment."
  } finally {
    $("send").disabled = false
  }
})
`
  )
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
