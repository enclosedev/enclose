// A length of ring going round one of the round buttons at the side of the view, over
// and over, as round what is waited for in the middle of it: that something the button
// has is at work meanwhile. The PCB button has it while an agent is at a board, and the
// Download button while a Blender file is being made.

/** How far across it is, px: the button, and its own ring. */
const RING_SIZE = 38
/** How thick its line is, px: a little more than the ring it goes round. */
const RING_WEIGHT = 1.5
/** How much of the way round the length that goes round is. */
const RING_ARC = 0.15

/**
 * Laid over the button, in a box of its own that is `relative`. It goes with the buttons
 * where they are put away.
 */
export function AtWorkRing() {
  return (
    <svg
      className="pointer-events-none absolute -inset-px animate-[passing_0.9s_linear_infinite] fill-none transition-opacity duration-200 group-data-[away]/tools:opacity-0 motion-reduce:animate-none"
      width={RING_SIZE}
      height={RING_SIZE}
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      strokeWidth={RING_WEIGHT}
      aria-hidden
    >
      <circle
        className="stroke-foreground"
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={(RING_SIZE - RING_WEIGHT) / 2}
        pathLength={1}
        strokeDasharray={1}
        strokeDashoffset={1 - RING_ARC}
      />
    </svg>
  )
}
