// Runs blueprint hidden-line removal off the main thread so the sheets of a model are
// drawn in parallel across CPU cores without holding up the window.
import { drawnNow, type Body, type Looking, type Stroke } from "./lines"

export type ToWorker =
  | { type: "bodies"; bodies: Body[] }
  | { type: "draw"; index: number; looking: Looking }

export type FromWorker = { type: "drawn"; index: number; strokes: Stroke[][] }

let bodies: Body[] = []

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data
  if (message.type === "bodies") {
    bodies = message.bodies
    return
  }
  const strokes = drawnNow(bodies, message.looking)
  self.postMessage({
    type: "drawn",
    index: message.index,
    strokes,
  } satisfies FromWorker)
}
