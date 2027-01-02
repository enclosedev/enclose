import * as React from "react"
import { cn } from "cn"
import {
  ChevronDownIcon,
  CornerLeftUpIcon,
  PinIcon,
  PlusIcon,
  ForwardIcon,
  EyeOffIcon,
} from "lucide-react"

import { NEW_GROUP, type ConversationSummary, type Project } from "@shared/api"
import { EXAMPLES, type Example } from "@shared/examples"
import { Button } from "@/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { GroupDialog } from "@/components/rename-group"
import { Spinner } from "@/components/ui/spinner"
import {
  DISCARD,
  MAKE_MAIN,
  MainMark,
  useVersionActions,
} from "@/components/version-actions"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { sizeOf } from "@/lib/model"
import { ShareDialog } from "@/components/share-dialog"
import { useFollowing } from "@/components/viewport/follow"
import { passedOff, pointedAt } from "@/components/viewport/kept"
import { MAC } from "@/lib/platform"
import { usePreferences } from "@/lib/preferences"
import { inOrder } from "@/lib/project-order"
import { useStack, useStore } from "@/lib/store"
import { ago, elapsed, useNow } from "@/lib/time"

/**
 * What fades out of anything that is put away (see Tucked), and back in. It is each thing
 * that fades, and not all of them as one: a card is glass, and glass inside something
 * that is fading has nothing behind it to be glass over.
 */
const FADES = "group-data-[away]/tuck:opacity-0"

/** What a card is, whether it is a project's or one of its earlier conversations'. */
const CARD = `glass pointer-events-auto relative flex w-full flex-col rounded-xl px-3 py-2.5 text-left ring-1 transition-[color,background-color,border-color,opacity] duration-200 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${FADES}`
/** The card of what is open, and the others. */
const LIT = "bg-sidebar-accent/90 shadow-sm ring-card-outline"
const UNLIT =
  "bg-sidebar-accent/45 ring-card-outline/35 hover:bg-sidebar-accent/65"

/** What is kept at the foot of the sidebar: one thing over another. */
const FOOT = "flex shrink-0 flex-col gap-2"

/** What a card is written in, and its name: the same size, and heavier. */
const SMALL = "text-[12px] leading-[1.4]"
const NAME = `truncate ${SMALL} font-medium`

/**
 * What there is to say of a conversation besides what was last said in it: that Claude is
 * in the middle of it, or has got to the end of it and it has not been looked at since.
 */
type News = "working" | "asking" | "board" | "done" | "failed"

function newsOf(
  conversation: ConversationSummary | null,
  finished: string[]
): News | null {
  if (!conversation) return null
  if (conversation.status !== "idle") return conversation.status
  if (conversation.job) return "board"
  if (!finished.includes(conversation.id)) return null
  return conversation.failed ? "failed" : "done"
}

/** How each is said on the card it is the news of, and under a card it is under. */
const NEWS: Record<News, { label: string; under: string; className: string }> =
  {
    working: {
      label: "Working",
      under: "Working in an earlier chat",
      className: "text-attention shimmer shimmer-color-attention-shimmer",
    },
    board: {
      label: "Making a board",
      under: "Making a board in an earlier chat",
      className: "text-attention shimmer shimmer-color-attention-shimmer",
    },
    asking: {
      label: "Needs you",
      under: "An earlier chat needs you",
      className: "text-attention",
    },
    done: {
      label: "Done",
      under: "An earlier chat is done",
      className: "text-foreground",
    },
    failed: {
      label: "Failed",
      under: "An earlier chat failed",
      className: "text-destructive",
    },
  }

/** Top right of a card: when the conversation on it was last carried on. */
function When({
  conversation,
  now,
}: {
  conversation: ConversationSummary
  now: number
}) {
  const finished = useStore((state) => state.finished)
  // one there is news of says that instead, across the end of the card
  if (newsOf(conversation, finished)) return null
  return (
    <span
      className={cn(SMALL, "shrink-0 text-muted-foreground/60 tabular-nums")}
    >
      {ago(conversation.updatedAt, now)}
    </span>
  )
}

/**
 * What a card says under its name: the last of its conversation, in the two lines there
 * is room for. It has the room of two lines whether it fills them or not, so that one
 * card is as tall as the next.
 */
function Said({
  conversation,
  otherwise,
}: {
  conversation: ConversationSummary | null
  /** what the card says when there is no conversation on it */
  otherwise: string
}) {
  return (
    <span
      className={cn(SMALL, "line-clamp-2 min-h-[2lh] text-muted-foreground")}
    >
      {conversation
        ? (conversation.gist ?? conversation.lastMessage)
        : otherwise}
    </span>
  )
}

/**
 * Under the word that a card's conversation is being worked on: for how long it has
 * been, in the same colour and a lighter letter.
 */
function Going({ since }: { since: number }) {
  // (it is counted in seconds to begin with, which the cards' own clock is too slow for)
  const now = useNow(1000)
  return (
    <span className="font-normal tabular-nums">{elapsed(now - since)}</span>
  )
}

/**
 * Everything written on a card. While there is news of the card's conversation all of
 * it, the name included, gives way at its far end to the card's saying so, half way up
 * the card: the name is on show elsewhere, and this is the news. It gives way to all but
 * a trace of itself, which is still to be made out behind that.
 */
function Written({
  conversation,
  meanwhile = null,
  children,
}: {
  conversation: ConversationSummary | null
  /**
   * A conversation under the card that is being worked on, where the card's own has no
   * news: the card says so, and for how long, as it would of its own.
   */
  meanwhile?: ConversationSummary | null
  children: React.ReactNode
}) {
  const finished = useStore((state) => state.finished)
  const own = newsOf(conversation, finished)
  const news = own ?? newsOf(meanwhile, finished)
  const told = own ? conversation : meanwhile
  return (
    <>
      <span
        className={cn(
          "flex flex-col gap-0.5",
          news &&
            "[mask-image:linear-gradient(to_right,black_calc(100%-6.75rem),rgb(0_0_0/0.04)_calc(100%-4.375rem))]"
        )}
      >
        {children}
      </span>
      {news && (
        <span
          className={cn(
            SMALL,
            "absolute top-1/2 right-3 flex -translate-y-1/2 flex-col items-end font-medium",
            // (the light that passes along one being worked on passes along both its lines)
            NEWS[news].className
          )}
        >
          {NEWS[news].label}
          {news === "working" && told?.since != null && (
            // (as if begun later, by as long as the user was away from it)
            <Going since={told.since + told.away} />
          )}
          {news === "board" && told?.job && <Going since={told.job.since} />}
        </span>
      )}
    </>
  )
}

/**
 * The bottom edge of a card with earlier conversations under it, and the sliver of the
 * next of them that shows below. This is what is pressed to spread them out; the rest
 * of the card opens what is on it. If Claude is in the middle of one of those under the
 * card, the sliver is tall enough to say so.
 */
function Under({
  count,
  news,
  said = false,
  onSpread,
}: {
  count: number
  /** what there is to say of one of them, if there is anything */
  news: News | null
  /** the card over it says that already: this says only where */
  said?: boolean
  onSpread: () => void
}) {
  const label = count === 1 ? "1 earlier version" : `${count} earlier versions`
  return (
    <Tooltip disableHoverablePopup>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-expanded={false}
            onClick={onSpread}
            // a little of the card's own edge, and what is under it
            className={cn(
              "group/under pointer-events-auto absolute inset-x-0 z-10 cursor-pointer outline-none",
              news ? "-bottom-7.5 h-9" : "-bottom-3.5 h-5"
            )}
          />
        }
      >
        {/* The card beneath, as much of it as shows: it comes out a little to be pressed.
            It starts just under the edge of the card over it, which is drawn outside
            that card and would otherwise be covered. */}
        <span
          className={cn(
            "glass absolute inset-x-2.5 top-1.75 flex items-center gap-1 rounded-b-lg border-x border-b border-foreground/5 bg-sidebar-accent/45 px-2.5 transition-[height,opacity] duration-200",
            FADES,
            news
              ? "h-6 group-hover/under:h-6.5 group-focus-visible/under:h-6.5"
              : "h-2.5 group-hover/under:h-3.5 group-focus-visible/under:h-3.5"
          )}
        >
          {news && (
            <>
              <span
                className={cn(
                  SMALL,
                  "min-w-0 truncate",
                  news === "working"
                    ? "shimmer text-muted-foreground shimmer-color-foreground"
                    : NEWS[news].className
                )}
              >
                {said ? "In an earlier chat" : NEWS[news].under}
              </span>
              <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
            </>
          )}
        </span>
        <span className="sr-only">{label}</span>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

/** The projects of one group, as the list has them one after another. */
type Listed = { group: Project["group"]; projects: Project[] }

/** The projects as the list has them, by their groups, in the order they come. */
function byGroup(projects: Project[]): Listed[] {
  const listed: Listed[] = []
  for (const project of projects) {
    const last = listed.at(-1)
    if (last?.group.id === project.group.id) last.projects.push(project)
    else listed.push({ group: project.group, projects: [project] })
  }
  return listed
}

/** The projects' groups as the list has them, in the order chosen in the settings. */
function useListed(): Listed[] {
  const projects = useStore((state) => state.projects)
  const order = usePreferences((state) => state.projectOrder)
  const manual = usePreferences((state) => state.manualOrder)
  return React.useMemo(
    () => byGroup(inOrder(projects, order, manual)),
    [projects, order, manual]
  )
}

/**
 * What a heading over the view is drawn in, having no card of its own: white, set off
 * against whatever is behind it (a difference blend), so that it is light over the dark
 * of the view and dark over a light model. Not all the way: as quiet as the name of a
 * card's conversation over the dark, and all the way under the pointer. (In the colour,
 * not the opacity of all of it, so that what is under the pointer can be.)
 */
const OVER_VIEW = "text-white/70 mix-blend-difference"

/**
 * Over the projects of a group, as wide as their cards: what the group goes by, which is
 * renamed by clicking it (where the whole group can be hidden too), a line out to what
 * is done with the group: a new project in it, sharing it (lit while it is shared,
 * turning while it goes up), and pinning all of it to the top of the list.
 */
function GroupHeading({ group }: { group: Project["group"] }) {
  const createProject = useStore((state) => state.createProject)
  const setSharing = useStore((state) => state.setSharing)
  const shared = useStore((state) => Boolean(state.shares.shares[group.id]))
  const uploading = useStore(
    (state) => state.shares.working?.group === group.id
  )
  const [renaming, setRenaming] = React.useState(false)
  const name = group.name ?? NEW_GROUP
  return (
    <div
      data-group-heading
      className={cn(OVER_VIEW, "flex w-49 items-center", FADES)}
    >
      <button
        type="button"
        title="Rename"
        onClick={() => setRenaming(true)}
        className={cn(
          SMALL,
          "pointer-events-auto min-w-0 shrink cursor-pointer truncate rounded-md text-left transition-colors outline-none hover:text-white focus-visible:ring-[3px] focus-visible:ring-ring/50"
        )}
      >
        {name}
      </button>
      <span aria-hidden className="mx-2 h-px min-w-4 flex-1 bg-white/10" />
      <Tooltip disableHoverablePopup>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              className="pointer-events-auto hover:bg-white/15 hover:text-white dark:hover:bg-white/15"
              onClick={() => void createProject(group.id)}
            />
          }
        >
          <PlusIcon />
          <span className="sr-only">New project in {name}</span>
        </TooltipTrigger>
        <TooltipContent side="right">New project in {name}</TooltipContent>
      </Tooltip>
      <Tooltip disableHoverablePopup>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-pressed={shared}
              className={cn(
                "pointer-events-auto hover:bg-white/15 hover:text-white dark:hover:bg-white/15",
                shared && "text-white"
              )}
              onClick={() => setSharing(group.id)}
            />
          }
        >
          {uploading ? <Spinner /> : <ForwardIcon />}
          <span className="sr-only">
            {shared ? `${name} is shared` : `Share ${name}`}
          </span>
        </TooltipTrigger>
        <TooltipContent side="right">
          {uploading ? "Sharing…" : shared ? "Shared" : "Share"}
        </TooltipContent>
      </Tooltip>
      <Tooltip disableHoverablePopup>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-pressed={group.pinned}
              className="pointer-events-auto hover:bg-white/15 hover:text-white dark:hover:bg-white/15"
              onClick={() => {
                // (it goes to its new place from where it is, and the others make way)
                notePlaces()
                void window.cad.projects.pin(group.id, !group.pinned)
              }}
            />
          }
        >
          <PinIcon fill={group.pinned ? "currentColor" : "none"} />
          <span className="sr-only">
            {group.pinned ? "Unpin" : "Pin to top"}
          </span>
        </TooltipTrigger>
        <TooltipContent side="right">
          {group.pinned ? "Unpin" : "Pin to top"}
        </TooltipContent>
      </Tooltip>
      {renaming && (
        <GroupDialog
          group={{ id: group.id, name, named: group.name }}
          onClose={() => setRenaming(false)}
        />
      )}
    </div>
  )
}

/**
 * A project: its card, which is the conversation being carried on about it or the offer
 * of a new one, and under the card the conversations had before, which spread out below
 * it when asked for.
 */
function ProjectCard({ project, now }: { project: Project; now: number }) {
  const active = useStore((state) => state.activeId === project.id)
  const openConversation = useStore((state) => state.openConversation)
  const hideProject = useStore((state) => state.hideProject)
  // In PCB mode the button that hides the project is not on its card: a red cross is
  // what leaves PCB mode there, and the two are not to be taken for each other. (The
  // card's menu still has it, which is not pressed by mistake.)
  const onBoard = useStore((state) => state.view.board !== null)
  const { cover, under, open } = useStack(project, now)
  const [spread, setSpread] = React.useState(false)
  const [renaming, setRenaming] = React.useState(false)
  const naming = React.useRef<HTMLInputElement>(null)
  // News of one of the conversations under the card, which the card itself has nothing
  // to say of: the edge under it does. Claude being in the middle of one comes first.
  const finished = useStore((state) => state.finished)
  const newsUnder =
    newsOf(under.find((c) => c.status !== "idle") ?? null, finished) ??
    newsOf(under.find((c) => finished.includes(c.id)) ?? null, finished)
  // One of them being worked on is said on the card too, with how long it has been, as
  // the card's own would be: the edge under it then says only where.
  const meanwhile =
    (newsOf(cover, finished) === null &&
      under.find((c) =>
        ["working", "board"].includes(newsOf(c, finished) ?? "")
      )) ||
    null
  const openUnder = under.some((c) => c.id === open?.id)
  const lit = active && !(spread && openUnder)
  // The card of the project that is opened is brought to where it can be seen: a new
  // one comes in at the top of the list, which may have been scrolled a long way down.
  const card = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (active) card.current?.scrollIntoView({ block: "nearest" })
  }, [active])

  return (
    // (as far from the edge of the list, when it is brought there, as its own edge is drawn)
    // (the pointer resting on it, or on one of its conversations, loads its model ahead:
    // see viewport/kept.ts)
    <div
      ref={card}
      className="flex shrink-0 scroll-my-1 flex-col gap-1.5"
      onPointerEnter={() => pointedAt(project.id)}
      onPointerLeave={passedOff}
    >
      {/* the card is one button, and closing it another beside it: one cannot go in the other */}
      <div
        className={cn(
          "group/card relative w-49",
          // room for the one that shows under it
          under.length > 0 && !spread && (newsUnder ? "mb-6.75" : "mb-2.75")
        )}
      >
        <ProjectMenu
          project={project}
          naming={naming}
          onRename={() => setRenaming(true)}
        >
          <button
            type="button"
            aria-current={active}
            onClick={() => openConversation(project.id, cover?.id ?? null)}
            className={cn(CARD, lit ? LIT : UNLIT)}
          />
          <Written conversation={cover} meanwhile={meanwhile}>
            <span className="flex items-baseline justify-between gap-2">
              {/* (it keeps its room while it is written over: the card stays as tall) */}
              <span
                className={cn(
                  "flex min-w-0 items-center gap-1",
                  renaming && "invisible"
                )}
              >
                <span className={NAME}>{project.name}</span>
                {/* which of the versions spread out under it is the main one */}
                {spread && cover?.main && <MainMark />}
              </span>
              {/* makes way for the close button while the pointer is on the card */}
              {cover && !renaming && (
                <span className="flex self-stretch transition-opacity group-focus-within/card:opacity-0 group-hover/card:opacity-0">
                  <When conversation={cover} now={now} />
                </span>
              )}
            </span>
            <Said
              conversation={cover}
              otherwise={
                under.length > 0 ? "Start a new session" : "No messages yet"
              }
            />
          </Written>
        </ProjectMenu>
        {renaming ? (
          <Naming
            ref={naming}
            project={project}
            // (short of what the card says of its conversation, across its far end)
            short={newsOf(cover, finished) !== null || meanwhile !== null}
            onDone={() => setRenaming(false)}
          />
        ) : onBoard ? null : (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Hide ${project.name}`}
            title="Hide project"
            className="pointer-events-auto absolute top-1.5 right-1.5 opacity-0 transition-[opacity,color,background-color] group-hover/card:opacity-100 focus-visible:opacity-100"
            onClick={() => void hideProject(project.id)}
          >
            <EyeOffIcon />
          </Button>
        )}
        {under.length > 0 && !spread && (
          <Under
            count={under.length}
            news={newsUnder}
            said={
              meanwhile !== null &&
              (newsUnder === "working" || newsUnder === "board")
            }
            onSpread={() => setSpread(true)}
          />
        )}
      </div>
      {spread &&
        under.map((conversation, index) => (
          <div
            key={conversation.id}
            className="flex animate-in items-center duration-150 fade-in slide-in-from-top-1"
          >
            {/* set in from the card they came out from under, which leaves room beside
                the first of them for what puts them back */}
            <span className="flex w-8 shrink-0 justify-center">
              {index === 0 && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Put the earlier conversations back"
                  className={cn(
                    "pointer-events-auto text-muted-foreground",
                    FADES
                  )}
                  onClick={() => setSpread(false)}
                >
                  <CornerLeftUpIcon />
                </Button>
              )}
            </span>
            <VersionMenu
              project={project}
              conversation={conversation}
              shown={active && open?.id === conversation.id}
            >
              <button
                type="button"
                aria-current={active && open?.id === conversation.id}
                onClick={() => openConversation(project.id, conversation.id)}
                className={cn(
                  CARD,
                  "w-49",
                  active && open?.id === conversation.id ? LIT : UNLIT
                )}
              >
                <Written conversation={conversation}>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1">
                      {/* named as the panel's heading names it: what it was called,
                          or else which version of the project it is */}
                      <span className={NAME}>
                        {conversation.name ?? `Version ${conversation.version}`}
                      </span>
                      {conversation.main && <MainMark />}
                    </span>
                    <When conversation={conversation} now={now} />
                  </span>
                  <Said conversation={conversation} otherwise="" />
                </Written>
              </button>
            </VersionMenu>
          </div>
        ))}
    </div>
  )
}

/**
 * A project whose folder is not where it was: dimmed, saying so, with where it was to be
 * seen on the pointer, and nothing to open. Clicked, it asks where the folder is now, and
 * goes on from there; it can be taken off the list too. It is a project again, with its
 * conversations, once its folder is back where it was as well (the app looks again each
 * time its window is turned to).
 */
function MissingCard({ project }: { project: Project }) {
  const hideProject = useStore((state) => state.hideProject)
  const [trouble, setTrouble] = React.useState<string | null>(null)
  return (
    <div className="group/missing relative w-49">
      <button
        type="button"
        title={`Was at ${project.path}`}
        onClick={async () =>
          setTrouble(await window.cad.projects.locate(project.id))
        }
        className={cn(
          CARD,
          UNLIT,
          "w-full cursor-pointer text-left opacity-60 transition-opacity outline-none hover:bg-sidebar-accent/45 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        )}
      >
        <span className={cn(NAME, "pr-5")}>{project.name}</span>
        <span className={cn(SMALL, "text-muted-foreground")}>
          {trouble ?? (
            <>
              Folder not found ·{" "}
              <span className="text-foreground underline-offset-2 group-hover/missing:underline">
                Locate…
              </span>
            </>
          )}
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Hide ${project.name}`}
        title="Hide project"
        className="pointer-events-auto absolute top-1.5 right-1.5 transition-[color,background-color]"
        onClick={() => void hideProject(project.id)}
      >
        <EyeOffIcon />
      </Button>
    </div>
  )
}

/**
 * Something in the list that can be put away, and brought back: it closes up to nothing
 * as it fades, and whatever is under it in the list comes up to where it was. Neither
 * slowly nor in a hurry. Put away, nothing of it is there to be pressed. Or it only
 * fades (`faded`), and keeps its place: for when all of the list goes at once, and
 * there is nothing left to come up to where it was.
 */
function Tucked({
  away,
  faded = false,
  children,
  ref,
  onPointerDown,
}: {
  away: boolean
  faded?: boolean
  children: React.ReactNode
  ref?: React.Ref<HTMLDivElement>
  /** a press on it, which may become a drag of its group to another place in the list */
  onPointerDown?: React.PointerEventHandler<HTMLDivElement>
}) {
  return (
    <div
      ref={ref}
      onPointerDown={onPointerDown}
      inert={away || faded}
      data-away={away || faded || undefined}
      className={cn(
        "group/tuck grid shrink-0 transition-[grid-template-rows,margin-bottom] duration-300 ease-in-out motion-reduce:transition-none",
        // with nothing of it left, nor is the room the list keeps between two things
        away ? "-mb-1.5 grid-rows-[0fr]" : "grid-rows-[1fr]"
      )}
    >
      {/* (what closes up cuts off whatever is outside it, and a card's edge is drawn
          just outside the card: there is that much room round it) */}
      <div className="-m-1 min-h-0 overflow-hidden p-1">{children}</div>
    </div>
  )
}

/**
 * A project's name, being written over where it is on its card: Enter, or clicking
 * away, keeps what is written, and Esc leaves the name as it was, as does nothing
 * written at all. It lies over the card and is no part of it: the card is a button, and
 * a box to write in cannot go in one.
 */
function Naming({
  project,
  short,
  onDone,
  ref,
}: {
  project: Project
  /** the far end of the card is taken, and the box stops short of it */
  short: boolean
  onDone: () => void
  ref: React.Ref<HTMLInputElement>
}) {
  const [written, setWritten] = React.useState(project.name)
  const left = React.useRef(false)
  // done with once, however it is left: Enter and Esc are both followed by the box
  // losing the caret, which on its own would be clicking away
  const leave = (keep: boolean) => {
    if (left.current) return
    left.current = true
    onDone()
    const name = written.replace(/\s+/g, " ").trim()
    if (keep && name && name !== project.name)
      void window.cad.projects.rename(project.id, name)
  }
  return (
    <input
      ref={ref}
      autoFocus
      aria-label="The project's name"
      value={written}
      onChange={(event) => setWritten(event.target.value)}
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        if (event.key === "Enter") leave(true)
        if (event.key !== "Escape") return
        // not kept, and not taken for leaving anything else
        event.stopPropagation()
        leave(false)
      }}
      onBlur={() => leave(true)}
      // over the name, its letters where the name's were
      className={cn(
        SMALL,
        "pointer-events-auto absolute top-1.5 left-1.5 h-6 rounded-md bg-foreground/8 px-1.5 font-medium outline-none",
        short ? "right-19" : "right-1.5"
      )}
    />
  )
}

/** A card, with what else can be done with its project on a right-click. */
function ProjectMenu({
  project,
  naming,
  onRename,
  children,
}: {
  project: Project
  /** where the project's name is written over, while it is */
  naming: React.RefObject<HTMLInputElement | null>
  /** have its name written over, on its card */
  onRename: () => void
  /** the card's button, then what goes in it */
  children: [React.ReactElement, ...React.ReactNode[]]
}) {
  const hideProject = useStore((state) => state.hideProject)
  const recolour = useStore((state) => state.recolour)
  const setSharing = useStore((state) => state.setSharing)
  const shared = useStore((state) =>
    Boolean(state.shares.shares[project.group.id])
  )
  const [card, ...inside] = children
  // the groups it can go in, and whether it has others with it where it is
  const groups = useListed()
  const others = groups.filter(({ group }) => group.id !== project.group.id)
  const alone =
    groups.find(({ group }) => group.id === project.group.id)?.projects
      .length === 1
  const move = (group: string | null) => {
    // (it goes to its new place from where it is, and the others make way)
    notePlaces()
    void window.cad.projects.move(project.id, group)
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger render={card}>{inside}</ContextMenuTrigger>
      {/* closed to have the name written, it leaves the caret in the name and not on the card */}
      <ContextMenuContent finalFocus={() => naming.current ?? true}>
        <ContextMenuGroup>
          <ContextMenuItem
            onClick={() => void window.cad.projects.reveal(project.id)}
          >
            Open folder
          </ContextMenuItem>
          {/* its group's package, the one file that is sent: a speaker with its mic */}
          <ContextMenuItem
            onClick={() => void window.cad.projects.showInFolder(project.id)}
          >
            {MAC ? "Show in Finder" : "Show in folder"}
          </ContextMenuItem>
          <ContextMenuItem onClick={() => setSharing(project.group.id)}>
            {shared ? "Shared…" : alone ? "Share…" : "Share group…"}
          </ContextMenuItem>
          <ContextMenuItem onClick={onRename}>Rename</ContextMenuItem>
          {project.manifest && (
            <ContextMenuItem onClick={() => recolour(project.id)}>
              Recolor
            </ContextMenuItem>
          )}
          {(others.length > 0 || !alone) && (
            <ContextMenuSub>
              <ContextMenuSubTrigger>Move to group</ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-48">
                {others.map(({ group }) => (
                  <ContextMenuItem
                    key={group.id}
                    onClick={() => move(group.id)}
                  >
                    <span className="truncate">{group.name ?? NEW_GROUP}</span>
                  </ContextMenuItem>
                ))}
                {!alone && (
                  <>
                    {others.length > 0 && <ContextMenuSeparator />}
                    <ContextMenuItem onClick={() => move(null)}>
                      New group
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          {/* kept as it is, all of it, and shown again from Settings, Account */}
          <ContextMenuItem onClick={() => void hideProject(project.id)}>
            Hide project
          </ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * One of the conversations under a card, with what can be done with its version on a
 * right-click: made the main one, or discarded. As it is, where nothing can.
 */
function VersionMenu({
  project,
  conversation,
  shown,
  children,
}: {
  project: Project
  conversation: ConversationSummary
  /** the panel shows it */
  shown: boolean
  children: React.ReactElement
}) {
  const actions = useVersionActions(
    project.id,
    conversation,
    project.conversations,
    shown
  )
  if (!actions) return children
  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent>
        <ContextMenuGroup>
          <ContextMenuItem onClick={actions.makeMain}>
            {MAKE_MAIN}
          </ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuItem
            variant="destructive"
            disabled={!actions.discardable}
            onClick={actions.discard}
          >
            {DISCARD}
          </ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** How long a card takes to slide to its new place in the list. */
const SLIDING_MS = 400

/** The cards in the list, by project, and the headings of their groups. */
const cards = new Map<string, HTMLElement>()
/** where each card was, before what is to change their order next */
let were: Map<string, number> | null = null

/** What holds a project's card in the list, for it to be found to slide. */
const holding = (id: string) => (card: HTMLDivElement | null) => {
  if (card) cards.set(id, card)
  else cards.delete(id)
}

/**
 * Note where every card in the list is now, ahead of something that will change their
 * order (see `useSliding`): for a moment, after which nothing is waited for any more.
 */
function notePlaces() {
  const noted = new Map(
    [...cards].map(([id, card]) => [id, card.getBoundingClientRect().top])
  )
  were = noted
  setTimeout(() => {
    if (were === noted) were = null
  }, 1000)
}

/**
 * Has the cards that change places in the list slide there from where they were noted
 * to be (see `notePlaces`), and not jump: a project pinned goes up to the top, over the
 * ones it passes, as they make way below it. Only the same projects in another order
 * move so: where one has come or gone, the cards are where they are drawn, as ever.
 */
function useSliding(order: string) {
  React.useLayoutEffect(() => {
    const tops = were
    were = null
    if (!tops || tops.size !== cards.size) return
    if (![...cards.keys()].every((id) => tops.has(id))) return
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
    for (const [id, card] of cards) {
      const by = (tops.get(id) ?? 0) - card.getBoundingClientRect().top
      if (Math.abs(by) < 1) continue
      // (one going up goes over the ones it passes, which go down under it)
      if (by > 0) card.style.zIndex = "1"
      const sliding = card.animate(
        [{ transform: `translateY(${by}px)` }, { transform: "none" }],
        { duration: SLIDING_MS, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }
      )
      void sliding.finished
        .catch(() => {})
        .finally(() => {
          card.style.zIndex = ""
        })
    }
  }, [order])
}

/** How far a press on a card goes before it is a drag, and not a click (px). */
const DRAG_FROM = 5
/** The room the list keeps between one thing and the next (gap-1.5, px). */
const BETWEEN = 6
/** How long the groups a dragged one passes take to make way for it. */
const MAKING_WAY = "transform 200ms cubic-bezier(0.32, 0.72, 0, 1)"

/** What is in the list of a group: its heading and its cards, top to bottom. */
const partsOf = ({ group, projects }: Listed) =>
  [`group-${group.id}`, ...projects.map((project) => project.id)]
    .map((id) => cards.get(id))
    .filter((card): card is HTMLElement => card !== undefined)

/**
 * A group taken by its heading or any of its cards and dragged up or down the list, to
 * another place: the groups it passes make way for it, and where it is let go of is
 * where it is put (`onPut`, with every group's id in the new order). Pinned groups are
 * moved among themselves, over the rest, and the rest among themselves. Esc puts it back.
 * Gives what a press on a group's heading or card is handed to; null where nothing can
 * be dragged.
 */
function useGroupDrag(
  groups: Listed[],
  can: boolean,
  onPut: (order: string[]) => void
) {
  const now = React.useRef({ groups, onPut })
  React.useLayoutEffect(() => {
    now.current = { groups, onPut }
  })
  const press = React.useCallback(
    (groupId: string) => (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey) return
      // (what is written in, on a card, is no part of it to drag)
      if ((event.target as HTMLElement).closest("input, textarea")) return
      const { groups } = now.current
      const from = groups.findIndex(({ group }) => group.id === groupId)
      if (from < 0) return
      const pinned = groups[from].group.pinned
      const startY = event.clientY
      type Block = {
        at: number
        parts: HTMLElement[]
        top: number
        mid: number
      }
      let dragging: {
        blocks: Block[]
        mine: Block
        tall: number
        least: number
        most: number
        to: number
      } | null = null

      const begin = () => {
        // the groups it can go among: the pinned ones, or the rest
        const blocks = groups
          .map((listed, at) => ({ listed, at }))
          .filter(({ listed }) => listed.group.pinned === pinned)
          .map(({ listed, at }) => {
            const parts = partsOf(listed)
            const top = parts[0].getBoundingClientRect().top
            const bottom = parts.at(-1)!.getBoundingClientRect().bottom
            return { at, parts, top, mid: (top + bottom) / 2, bottom }
          })
        if (blocks.length < 2) return null
        const mine = blocks.find((block) => block.at === from)!
        const tall = mine.bottom - mine.top + BETWEEN
        document.body.style.userSelect = "none"
        document.body.style.cursor = "grabbing"
        for (const part of mine.parts) {
          part.style.position = "relative"
          part.style.zIndex = "30"
        }
        for (const block of blocks)
          if (block !== mine)
            for (const part of block.parts) part.style.transition = MAKING_WAY
        return {
          blocks,
          mine,
          tall,
          // no further than the first of them, or the last
          least: blocks[0].top - mine.top,
          most: blocks.at(-1)!.bottom - mine.bottom,
          to: from,
        }
      }

      const follow = (by: number) => {
        if (!dragging) return
        const { blocks, mine, tall, least, most } = dragging
        const moved = Math.min(most, Math.max(least, by))
        const mid = mine.mid + moved
        let to = mine.at
        for (const block of blocks) {
          if (block === mine) continue
          // one it has gone past moves over into the room it left (even, at the end
          // of the list, as it is where two as tall as each other meet)
          const shift =
            block.at > mine.at && block.mid <= mid
              ? -tall
              : block.at < mine.at && block.mid >= mid
                ? tall
                : 0
          if (shift < 0) to = Math.max(to, block.at)
          if (shift > 0) to = Math.min(to, block.at)
          for (const part of block.parts)
            part.style.transform = shift ? `translateY(${shift}px)` : ""
        }
        for (const part of mine.parts)
          part.style.transform = `translateY(${moved}px)`
        dragging.to = to
      }

      const clear = () => {
        document.body.style.userSelect = ""
        document.body.style.cursor = ""
        for (const block of dragging?.blocks ?? [])
          for (const part of block.parts) {
            part.style.transition = ""
            part.style.transform = ""
            part.style.position = ""
            part.style.zIndex = ""
          }
      }

      const stop = () => {
        window.removeEventListener("pointermove", onMove)
        window.removeEventListener("pointerup", onUp)
        window.removeEventListener("pointercancel", onCancel)
        window.removeEventListener("keydown", onKey, true)
      }

      // the click a drag ends in is not one: it opens nothing
      const swallowClick = () => {
        const swallow = (click: MouseEvent) => {
          click.stopPropagation()
          click.preventDefault()
        }
        window.addEventListener("click", swallow, { capture: true, once: true })
        setTimeout(() =>
          window.removeEventListener("click", swallow, { capture: true })
        )
      }

      /** Put the groups back where they were, sliding there. */
      const back = () => {
        notePlaces()
        const noted = were
        clear()
        were = null
        if (!noted) return
        for (const block of dragging?.blocks ?? [])
          for (const part of block.parts) {
            const id = [...cards].find(([, card]) => card === part)?.[0]
            const was = id === undefined ? undefined : noted.get(id)
            if (was === undefined) continue
            const off = was - part.getBoundingClientRect().top
            if (Math.abs(off) < 1) continue
            part.animate(
              [{ transform: `translateY(${off}px)` }, { transform: "none" }],
              { duration: 200, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }
            )
          }
      }

      function onMove(move: PointerEvent) {
        const by = move.clientY - startY
        if (!dragging) {
          if (Math.abs(by) < DRAG_FROM) return
          dragging = begin()
          if (!dragging) return stop()
        }
        follow(by)
      }
      function onUp() {
        stop()
        if (!dragging) return
        swallowClick()
        const { to } = dragging
        if (to === from) return back()
        const order = now.current.groups.map(({ group }) => group.id)
        const [moving] = order.splice(from, 1)
        order.splice(to, 0, moving)
        // (from where it was let go of, and the others from where they made way to)
        notePlaces()
        clear()
        now.current.onPut(order)
      }
      function onCancel() {
        stop()
        if (dragging) back()
      }
      function onKey(key: KeyboardEvent) {
        if (key.key !== "Escape" || !dragging) return
        key.preventDefault()
        key.stopPropagation()
        stop()
        back()
        // and the press that is still down is let go of to no end
        swallowClick()
      }

      window.addEventListener("pointermove", onMove)
      window.addEventListener("pointerup", onUp)
      window.addEventListener("pointercancel", onCancel)
      window.addEventListener("keydown", onKey, true)
    },
    []
  )
  return can && groups.length > 1 ? press : null
}

/** One of the app's examples, in the list of what a project is started from. */
function ExampleItem({ example }: { example: Example }) {
  const startExample = useStore((state) => state.startExample)
  const received = useStore((state) => state.starting[example.id])
  const starting = received !== undefined
  return (
    <DropdownMenuItem
      disabled={starting}
      onClick={() => void startExample(example.id)}
    >
      {example.name}
      <span className="ml-auto pl-4 text-xs text-muted-foreground tabular-nums">
        {starting && received > 0
          ? `${Math.floor((received / example.bytes) * 100)}%`
          : sizeOf(example.bytes)}
      </span>
    </DropdownMenuItem>
  )
}

/**
 * The projects: one card per folder, with what its conversation is up to, and its earlier
 * conversations under it, the one added last at the top. The cards float over the 3D view
 * rather than taking a column from it, so the model is never cut off at an edge;
 * everything between and below them still belongs to the view.
 *
 * Under the cards is the button a project is added with, and at the foot of the window
 * whatever the sidebar is given to keep there: the settings. With more cards than there
 * is room for, it is the cards that scroll, on down to the window's edge, and the button
 * stays over what is at the foot, with the cards going by behind the two of them.
 */
export function Sidebar({ children }: { children: React.ReactNode }) {
  const projects = useStore((state) => state.projects)
  const missing = useStore((state) => state.missing)
  // While it is a model's blueprint that is looked at, the sheets have the window: the
  // card of the project they are of stays, at the top, and the rest are put away. And
  // so it is while it is the model's assembly guides, whose covers have it likewise, in
  // PCB mode, where one of its circuit boards has it, on its inspiration board and its
  // map, and once Cmd+. has put the other projects away. (Cmd+. is of the project that is open: with
  // none open there is no view, and the cards are what there is.)
  const activeId = useStore((state) => state.activeId)
  const oneProject = useStore(
    (state) =>
      state.view.blueprint ||
      state.view.assembly ||
      state.view.board !== null ||
      state.view.inspiration ||
      state.view.map ||
      (state.cleared !== null && state.activeId !== null)
  )
  // The other projects are put away, as Cmd+. puts them, when an agent that is followed
  // (see viewport/follow.tsx) begins work in the open one: what it is making has the
  // window. They stay away when it is through, until they are asked back. (A project
  // opened with an agent at work in it already is not one it has just begun in.)
  const setCleared = useStore((state) => state.setCleared)
  const working = useStore(
    (state) =>
      state.projects
        .find((project) => project.id === state.activeId)
        ?.conversations.some((c) => c.status !== "idle") ?? false
  )
  const before = React.useRef({ activeId, working })
  React.useEffect(() => {
    const was = before.current
    before.current = { activeId, working }
    if (!working || was.working || was.activeId !== activeId) return
    if (useFollowing.getState().on && useStore.getState().cleared === null)
      setCleared("others")
  }, [activeId, working, setCleared])
  // And with only that put away, and for no other reason, there is a way to ask them
  // back under the card that is left.
  const lone = useStore(
    (state) =>
      state.cleared === "others" &&
      state.activeId !== null &&
      !state.view.blueprint &&
      !state.view.assembly &&
      state.view.board === null &&
      !state.view.inspiration &&
      !state.view.map &&
      state.view.sheet === null
  )
  // And while one sheet has the view to itself that card is gone too, and what is at
  // the foot with it: there is nothing over the sheet that is not the sheet's. They
  // fade where they are, and come back the same way. So it is once Cmd+. has given the
  // view the window to itself.
  const alone = useStore(
    (state) =>
      state.view.sheet !== null ||
      (state.cleared === "all" && state.activeId !== null)
  )
  const addProject = useStore((state) => state.addProject)
  const createProject = useStore((state) => state.createProject)
  // an example is a while coming, and the list it was picked from has closed by then:
  // the button it opens from says so until the project is there
  const starting = useStore((state) => Object.keys(state.starting).length > 0)
  const [adding, setAdding] = React.useState(false)
  const now = useNow()
  const groups = useListed()
  const change = usePreferences((state) => state.change)
  // a group dragged to another place puts the list in the user's own order, from then on
  const drag = useGroupDrag(groups, !oneProject && !alone, (order) =>
    change({ projectOrder: "manual", manualOrder: order })
  )
  useSliding(
    groups
      .map(({ group, projects }) =>
        [group.id, ...projects.map((project) => project.id)].join(" ")
      )
      .join(" ")
  )
  // with no projects the middle of the window is where one is started
  if (projects.length === 0 && missing.length === 0)
    return (
      <>
        <aside className="pointer-events-none absolute inset-x-0 top-0">
          <div className="drag pointer-events-auto h-12" />
        </aside>
        <div className={cn("absolute bottom-4 left-4.5", FOOT)}>{children}</div>
      </>
    )

  return (
    // wider than a card, by as far as the ones spread out from under it are set in
    <aside className="pointer-events-none absolute inset-y-0 left-0 flex w-68 flex-col">
      {/* (a group's, opened from its cards' menu: drawn over the window) */}
      <ShareDialog />
      {/* room for the window's traffic lights, and something to drag it by */}
      <div className="drag pointer-events-auto h-12 w-58 shrink-0" />
      {/* a list that scrolls cuts off whatever is outside it, and a card's edge is drawn
          just outside the card: it starts a little higher than the first card does */}
      <div className="-mt-1 flex min-h-0 grow [scrollbar-width:none] flex-col items-start gap-1.5 overflow-y-auto px-4.5 pt-1">
        {/* each group's heading, over its projects: put away with the projects that are
            put away, and taken for one of the cards in sliding to a new place */}
        {groups.flatMap(({ group, projects }) => [
          <Tucked
            key={`group-${group.id}`}
            ref={holding(`group-${group.id}`)}
            away={oneProject}
            faded={alone}
            onPointerDown={drag?.(group.id)}
          >
            <GroupHeading group={group} />
          </Tucked>,
          ...projects.map((project) => (
            <Tucked
              key={project.id}
              ref={holding(project.id)}
              away={oneProject && project.id !== activeId}
              faded={alone}
              onPointerDown={drag?.(group.id)}
            >
              <ProjectCard project={project} now={now} />
            </Tucked>
          )),
        ])}
        {/* (after the others: there is nothing to be done in them for now) */}
        {missing.map((project) => (
          <Tucked key={project.id} away={oneProject} faded={alone}>
            <MissingCard project={project} />
          </Tucked>
        ))}
        {/* What is under the cards takes the rest of the list's height, the button at
            the top of it and the settings at the foot. With no height left over it is
            the two of them one over the other, and that stays at the foot of the list
            as the cards go by: over them, and over what shows from under a card. */}
        <div className="sticky bottom-0 z-20 flex shrink-0 grow flex-col justify-between gap-2 pb-4">
          {/* under the one card that is left, with the others put away: brings them back */}
          <Tucked away={!lone}>
            <Button
              variant="ghost"
              size="xs"
              className={cn(
                "pointer-events-auto ml-0.5 text-muted-foreground",
                FADES
              )}
              onClick={() => setCleared(null)}
            >
              Show all projects
            </Button>
          </Tucked>
          <Tucked away={oneProject} faded={alone}>
            <DropdownMenu open={adding} onOpenChange={setAdding}>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="outline"
                          size="icon-sm"
                          className={cn(
                            "pointer-events-auto mt-1.5 shrink-0 bg-background shadow-sm",
                            FADES
                          )}
                        />
                      }
                    />
                  }
                >
                  {starting ? <Spinner /> : <PlusIcon />}
                  <span className="sr-only">New project</span>
                </TooltipTrigger>
                {!adding && (
                  <TooltipContent side="right">New project</TooltipContent>
                )}
              </Tooltip>
              <DropdownMenuContent side="right" align="start" className="w-56">
                <DropdownMenuGroup>
                  {/* (in a group of its own, a new project being a new thing) */}
                  <DropdownMenuItem onClick={() => void createProject()}>
                    New project
                    <DropdownMenuShortcut className="pl-4">
                      {MAC ? "⌘N" : "Ctrl N"}
                    </DropdownMenuShortcut>
                  </DropdownMenuItem>
                  {/* a Mac's picker takes files and folders alike; no other system's does */}
                  {MAC ? (
                    <DropdownMenuItem onClick={() => void addProject()}>
                      Open file or folder…
                      <DropdownMenuShortcut className="pl-4">
                        ⌘O
                      </DropdownMenuShortcut>
                    </DropdownMenuItem>
                  ) : (
                    <>
                      <DropdownMenuItem onClick={() => void addProject("file")}>
                        Open file…
                        <DropdownMenuShortcut className="pl-4">
                          Ctrl O
                        </DropdownMenuShortcut>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => void addProject("folder")}
                      >
                        Open folder…
                        <DropdownMenuShortcut className="pl-4">
                          Shift Ctrl O
                        </DropdownMenuShortcut>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Examples</DropdownMenuLabel>
                  {EXAMPLES.map((example) => (
                    <ExampleItem key={example.id} example={example} />
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </Tucked>
          <div
            inert={alone}
            className={cn(
              "transition-opacity duration-200",
              alone ? "opacity-0" : "pointer-events-auto",
              FOOT
            )}
          >
            {children}
          </div>
        </div>
      </div>
    </aside>
  )
}
