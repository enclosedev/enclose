// What the board in PCB mode costs to have made at JLCPCB, as it was last built: so many
// of it, all assembled, and shipped to the United States with the duties paid, as
// tscircuit reckons it (kit/board-cost.mjs). The app reckons it itself when the panel is
// opened on a board with none, or with one of an older build; and again when another
// quantity is chosen, or it is asked to.
import * as React from "react"
import { cn } from "cn"
import { ChevronDownIcon, RefreshCwIcon } from "lucide-react"

import type { BoardSummary } from "@shared/api"
import type { BoardCost, CostLine } from "@shared/board-format"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"

/** How many boards can be reckoned for: JLCPCB makes five at the fewest. */
const QUANTITIES = [5, 10, 25, 50, 100, 250, 500] as const

/** The quantity last chosen, for a board with no cost yet. */
let lastChosen: number = QUANTITIES[0]

/** What each line is called here, in a word or two: tscircuit's own says more. */
const SHORT: Record<string, string> = {
  fabrication: "PCB fabrication",
  assembly: "Assembly",
  parts: "Parts",
  shipping: "Shipping",
  import_taxes: "Import duties",
  disbursement_fee: "Duty handling fee",
  sales_tax: "Sales tax",
}

const dollars = (value: number) =>
  `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

/** A day of prices, "2026-11-12", as it is said: "Nov 12, 2026". */
function daySaid(day: string): string {
  const at = new Date(`${day}T12:00:00`)
  return Number.isNaN(at.getTime())
    ? day
    : at.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
}

type From = "opened" | "regenerated" | "quantity"

export function BoardCostPanel({
  projectId,
  board,
  className,
}: {
  projectId: string
  board: BoardSummary
  className?: string
}) {
  const cost = board.cost
  const built = board.built
  const building = board.building !== null
  // the quantity being reckoned for now, while it is
  const [reckoning, setReckoning] = React.useState<number | null>(null)
  // why it could not be, of the build it was asked of
  const [failed, setFailed] = React.useState<{
    of: number | null
    why: string
  } | null>(null)
  const quantity = reckoning ?? cost?.quantity ?? lastChosen
  const current = cost !== null && cost.of === built

  const reckon = React.useCallback(
    async (from: From, many: number) => {
      lastChosen = many
      setReckoning(many)
      setFailed(null)
      let why: string | null
      try {
        why = await window.cad.boards.cost(projectId, board.id, many, from)
      } catch (error) {
        why = error instanceof Error ? error.message : String(error)
      }
      setFailed(why === null ? null : { of: built, why })
      setReckoning(null)
    },
    [projectId, board.id, built]
  )

  // reckoned by itself for a build with none: once, and not while it is built again
  const asked = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (built === null || building || current || reckoning !== null) return
    const of = `${board.id}:${built}`
    if (asked.current === of) return
    asked.current = of
    void reckon("opened", cost?.quantity ?? lastChosen)
  }, [board.id, built, building, current, reckoning, cost, reckon])

  return (
    <div
      role="group"
      aria-label="What the board costs"
      // a press here takes the keys from nowhere: they go on being the view's
      onMouseDown={(event) => event.preventDefault()}
      className={cn(
        // as the list of parts is, which has the same place
        "pointer-events-auto flex w-88 flex-col overflow-hidden rounded-2xl bg-background shadow-lg ring-1 ring-foreground/10 select-none dark:bg-[color-mix(in_srgb,var(--sidebar),var(--foreground)_2.6%)]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
        <h2 className="min-w-0 text-[17px]/6 font-medium">Cost</h2>
        {built !== null && (
          <Quantity
            value={quantity}
            disabled={reckoning !== null || building}
            onChange={(many) => void reckon("quantity", many)}
          />
        )}
      </div>

      <div className="min-h-0 scroll-fade [scrollbar-width:none] overflow-y-auto">
        {built === null ? (
          <p className="px-5 pb-5 text-sm text-balance text-muted-foreground">
            The cost shows here once the board is built.
          </p>
        ) : cost === null ? (
          failed ? (
            <Failed why={failed.why} />
          ) : (
            <div className="flex items-center gap-2.5 px-5 pb-5 text-sm text-muted-foreground">
              <Spinner className="size-4" />
              Working out the cost…
            </div>
          )
        ) : (
          <>
            <div
              className={cn(
                "px-5 transition-opacity",
                reckoning !== null && "opacity-50"
              )}
            >
              <Total cost={cost} />
              <dl>
                {cost.lines.map((line) => (
                  <Row key={line.key} line={line} />
                ))}
              </dl>
            </div>
            {failed && <Failed why={failed.why} />}
            <Notes cost={cost} />
          </>
        )}
      </div>

      {built !== null && (
        <div className="flex flex-col gap-2.5 border-t border-foreground/10 px-5 pt-3.5 pb-5">
          <p className="text-xs text-muted-foreground">
            {reckoning !== null
              ? `Working out the cost of ${reckoning} boards…`
              : building
                ? "The board is being built: its cost is worked out again once it is done."
                : current
                  ? "Of the board as it was last built."
                  : cost
                    ? "Of an older build of the board."
                    : null}
          </p>
          <Button
            variant="secondary"
            className="w-full"
            disabled={reckoning !== null || building}
            onClick={() => void reckon("regenerated", quantity)}
          >
            {reckoning !== null ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCwIcon data-icon="inline-start" />
            )}
            Regenerate costs
          </Button>
        </div>
      )}
    </div>
  )
}

/** What all of it comes to, first and large, and what one board's is. */
function Total({ cost }: { cost: BoardCost }) {
  const { total } = cost
  return (
    <div
      className="pb-4"
      title={[total.label, total.note].filter(Boolean).join("\n")}
    >
      <div className="flex items-center gap-3">
        <p className="font-machine text-[28px]/9 tracking-tight tabular-nums">
          {dollars(total.total)}
        </p>
        {total.each !== null && (
          <p className="flex shrink-0 flex-col items-start text-muted-foreground">
            <span className="font-machine text-sm/4 tabular-nums">
              {dollars(total.each)}
            </span>
            <span className="text-xs/4">/board</span>
          </p>
        )}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        JLCPCB, assembled, shipped to the US
      </p>
    </div>
  )
}

/** A line of what it comes to: what, and at the far side, all of it. */
function Row({ line }: { line: CostLine }) {
  return (
    <div
      className="flex items-baseline justify-between gap-4 border-t border-foreground/10 py-2.5 text-sm"
      // (tscircuit's own word for it, what more it says of it, and one board's)
      title={[
        line.label,
        line.note,
        line.each !== null ? `${dollars(line.each)}/board` : null,
      ]
        .filter(Boolean)
        .join("\n")}
    >
      <dt className="min-w-0 text-muted-foreground">
        {SHORT[line.key] ?? line.label}
      </dt>
      <dd className="shrink-0 font-machine tabular-nums">
        {dollars(line.total)}
      </dd>
    </div>
  )
}

/** What more is to be known of the cost: how far it may be out, and what to look at. */
function Notes({ cost }: { cost: BoardCost }) {
  const { total } = cost
  const ranges = total.low !== total.total || total.high !== total.total
  const warnings = [
    ...cost.short.map(
      (part) =>
        `${part.names.join(", ")}${part.number ? ` (${part.number})` : ""}: JLCPCB has ${part.stock.toLocaleString("en-US")}, ${part.needed.toLocaleString("en-US")} needed`
    ),
    ...(cost.left.length > 0
      ? [`Not in the parts cost: ${cost.left.join(", ")}`]
      : []),
    ...cost.warnings,
  ]
  return (
    <div className="px-5 pb-4">
      {warnings.length > 0 && (
        <ul>
          {warnings.map((warning) => (
            <li
              key={warning}
              className="flex items-center gap-2.5 border-t border-foreground/10 py-3 text-xs text-unfinished"
            >
              <Mark />
              <span className="text-balance select-text">
                {/* ("6-layer" kept whole at the end of a line) */}
                {warning.replace(/(\d)-(?=\p{L})/gu, "$1\u2011")}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-foreground/10 pt-3 text-xs text-pretty text-muted-foreground">
        {ranges &&
          `An estimate: it may come to anything from ${dollars(total.low)} to ${dollars(total.high)}. `}
        Shipping and taxes are for delivery to the US with the duties paid.
        {cost.prices && ` Prices as of ${daySaid(cost.prices)}.`}
      </p>
    </div>
  )
}

function Failed({ why }: { why: string }) {
  return (
    <div className="flex items-center gap-2.5 px-5 pb-4 text-xs text-unfinished">
      <Mark />
      <span className="min-w-0 text-balance select-text">{why}</span>
    </div>
  )
}

/** What marks a warning: an exclamation mark in a ring of its colour, two lines high. */
function Mark() {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-unfinished/15">
      <svg
        viewBox="0 0 24 24"
        aria-hidden
        className="size-3 fill-none stroke-current [stroke-linecap:round]"
      >
        {/* (a width of their own: the icons over the view are drawn thin, these not) */}
        <line x1="12" x2="12" y1="4" y2="14" strokeWidth="4" />
        <line x1="12" x2="12.01" y1="20" y2="20" strokeWidth="4" />
      </svg>
    </span>
  )
}

/** How many boards it is reckoned for, to be chosen from a list. */
function Quantity({
  value,
  disabled,
  onChange,
}: {
  value: number
  disabled: boolean
  onChange: (quantity: number) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label="How many boards"
            className="shrink-0 border-input bg-transparent tabular-nums hover:bg-muted"
          />
        }
      >
        {value} boards
        <ChevronDownIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={String(value)}
          onValueChange={(chosen) => {
            const many = Number(chosen)
            if (many !== value) onChange(many)
          }}
        >
          {QUANTITIES.map((many) => (
            <DropdownMenuRadioItem
              key={many}
              value={String(many)}
              closeOnClick
              className="tabular-nums"
            >
              {many} boards
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
