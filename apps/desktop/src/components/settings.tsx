import * as React from "react"
import { cn } from "cn"
import {
  ChevronDownIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  PencilIcon,
  SunIcon,
  XIcon,
} from "lucide-react"

import { type Settings as AppSettings, VERSIONS_KEPT_DAYS } from "@shared/api"
import { DEFAULT_THEME, type Theme } from "@shared/theme-format"
import { ACCOUNT_DIALOGS, AccountPage } from "@/components/account"
import { Logo } from "@/components/mark"
import { Miniature } from "@/components/miniature"
import { PillSlider } from "@/components/pill-slider"
import { CheckAgain, Providers } from "@/components/providers"
import { Group, Row } from "@/components/setting"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { SETTLE_DAYS } from "@/lib/conversations"
import { ACCESS_WORDS } from "@/lib/manner"
import { RESTING_WIDTH } from "@/lib/mark"
import {
  PRESET_WORDS,
  PRESETS,
  presetOf,
  waysOf,
  type Drag,
  type Preset,
  type Way,
} from "@/lib/navigation"
import { MAC } from "@/lib/platform"
import {
  KEPT_MODELS,
  TURN_SPEED,
  usePreferences,
  ZOOM_SPEED,
} from "@/lib/preferences"
import { groupsOf, inOrder } from "@/lib/project-order"
import { play } from "@/lib/sounds"
import { dated } from "@/lib/saved"
import { useStore } from "@/lib/store"
import { paletteOf, previewOf, useThemes } from "@/lib/themes"

/** The sections, in the order they are listed: what is turned to most comes first. */
const SECTIONS = [
  { id: "general", label: "General" },
  { id: "navigation", label: "Navigation" },
  { id: "shortcuts", label: "Shortcuts" },
  { id: "providers", label: "Providers" },
  { id: "appearance", label: "Appearance" },
  { id: "account", label: "Account" },
  { id: "about", label: "About" },
] as const satisfies { id: string; label: string }[]

type SectionId = (typeof SECTIONS)[number]["id"]

/** How big the mark stands over the sections, px. */
const LOGO_SIZE = 28
/**
 * How far the mark stops short of the side of its square, px. It is moved over by as
 * much, so that it starts where the sections under it do.
 */
const LOGO_INSET = (LOGO_SIZE * (1 - RESTING_WIDTH)) / 2

/**
 * A choice of one out of a few, all of them in view. One that is to `fill` is as wide as
 * what holds it, and its options as wide as each other.
 */
function Choice<Value extends string>({
  value,
  onChange,
  options,
  label,
  fill,
}: {
  value: Value
  onChange: (value: Value) => void
  options: { value: Value; label: string }[]
  label: string
  fill?: boolean
}) {
  return (
    <ToggleGroup
      aria-label={label}
      variant="outline"
      size="sm"
      spacing={0}
      className={cn(fill && "w-full")}
      value={[value]}
      // one is always chosen: pressing the chosen one again changes nothing
      onValueChange={(chosen) => {
        const next = chosen.find((item) => item !== value) as Value | undefined
        if (next) onChange(next)
      }}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className={cn(
            "aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/85 aria-pressed:hover:text-primary-foreground",
            fill && "flex-1"
          )}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/**
 * A whole number of days, typed in, between `min` and `max`. What is typed counts as
 * soon as it is one; or, `once` done, as the box is left or Enter is pressed: for a
 * number that lets something go, which "1" on the way to "14" is not to do.
 */
function Days({
  value,
  onChange,
  label,
  min = SETTLE_DAYS.min,
  max = SETTLE_DAYS.max,
  once,
}: {
  value: number
  onChange: (days: number) => void
  label: string
  min?: number
  max?: number
  once?: boolean
}) {
  const [typed, setTyped] = React.useState(String(value))
  const counts = (text: string) => {
    const days = Number(text)
    return Number.isInteger(days) && days >= min && days <= max ? days : null
  }
  return (
    <>
      <Input
        type="number"
        inputMode="numeric"
        aria-label={label}
        min={min}
        max={max}
        step={1}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value)
          const days = counts(event.target.value)
          if (!once && days !== null) onChange(days)
        }}
        onKeyDown={(event) => {
          if (once && event.key === "Enter") event.currentTarget.blur()
        }}
        onBlur={() => {
          const days = once ? counts(typed) : null
          if (days !== null && days !== value) onChange(days)
          else setTyped(String(days ?? value))
        }}
        className="h-8 w-16 text-center tabular-nums"
      />
      <span className="text-sm text-muted-foreground">
        {value === 1 ? "day" : "days"}
      </span>
    </>
  )
}

/** How much room a folder takes, as it is said to someone: "294 MB", "1.2 GB". */
function roomOf(bytes: number): string {
  if (!bytes) return "Empty"
  if (bytes < 999_500) return `${Math.max(1, Math.round(bytes / 1000))} KB`
  if (bytes < 999_500_000) return `${Math.round(bytes / 1_000_000)} MB`
  return `${(bytes / 1_000_000_000).toFixed(1)} GB`
}

/** How much memory recent models may be kept in, as it is said: "Off", "500 MB", "1 GB". */
const memoryOf = (mb: number) =>
  mb === 0 ? "Off" : mb < 1000 ? `${mb} MB` : `${mb / 1000} GB`

function General() {
  const access = useStore((state) => state.access)
  const setAccess = useStore((state) => state.setAccess)
  const settleDays = usePreferences((state) => state.settleDays)
  const thinkingTokens = usePreferences((state) => state.thinkingTokens)
  const units = usePreferences((state) => state.units)
  const datedFiles = usePreferences((state) => state.datedFiles)
  const sounds = usePreferences((state) => state.sounds)
  const projectOrder = usePreferences((state) => state.projectOrder)
  const keptModels = usePreferences((state) => state.keptModels)
  const change = usePreferences((state) => state.change)
  const [settings, setSettings] = React.useState<AppSettings | null>(null)
  React.useEffect(() => {
    void window.cad.settings.get().then(setSettings)
  }, [])
  // the room the projects folder takes, and which folder that was measured for
  const [measured, setMeasured] = React.useState<{
    folder: string
    bytes: number
  } | null>(null)
  const folder = settings?.projectsFolder
  React.useEffect(() => {
    if (!folder) return
    let stale = false
    void window.cad.settings.projectsFolderSize().then((bytes) => {
      if (!stale) setMeasured({ folder, bytes })
    })
    return () => {
      stale = true
    }
  }, [folder])
  const size = measured && measured.folder === folder ? measured.bytes : null

  return (
    <>
      <Group title="New projects">
        <Row
          title="Projects folder"
          detail={
            <>
              Where new projects are saved.
              <span className="mt-1 block text-xs">
                <span className="font-mono text-[13px] break-all">
                  {folder ?? " "}
                </span>
                {size !== null && ` · ${roomOf(size)}`}
              </span>
            </>
          }
        >
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void window.cad.settings.revealProjectsFolder()}
          >
            Show
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void window.cad.settings.chooseProjectsFolder().then(setSettings)
            }
          >
            Change…
          </Button>
        </Row>
        <Row
          title="Opened files"
          detail="Names and groups the parts of CAD files you open."
        >
          <Switch
            aria-label="Look over opened files"
            checked={settings?.lookOver !== false}
            onCheckedChange={(on) =>
              void window.cad.settings.setLookOver(on).then(setSettings)
            }
          />
        </Row>
      </Group>
      <Group title="Sidebar">
        <Row
          title="Project order"
          detail={
            projectOrder === "asked"
              ? "Projects you last sent a message in come first. Pinned groups stay at the top."
              : projectOrder === "created"
                ? "Projects made last come first. Pinned groups stay at the top."
                : "In the order you drag them to in the sidebar. Pinned groups stay at the top."
          }
        >
          <Choice
            label="Project order"
            value={projectOrder}
            onChange={(value) =>
              change(
                value === "manual"
                  ? // by hand, they start out as they are listed now
                    {
                      projectOrder: value,
                      manualOrder: groupsOf(
                        inOrder(
                          useStore.getState().projects,
                          projectOrder,
                          usePreferences.getState().manualOrder
                        )
                      ),
                    }
                  : { projectOrder: value }
              )
            }
            options={[
              { value: "asked", label: "Last message" },
              { value: "created", label: "Created" },
              { value: "manual", label: "Manual" },
            ]}
          />
        </Row>
      </Group>
      <Group title="Memory">
        <Row
          halves
          title="Recent models"
          detail="Recently opened projects stay loaded, so switching back to one is instant. The oldest are let go first."
        >
          {/* (against the slider, whatever its length) */}
          <span className="w-13 shrink-0 text-right font-mono text-sm text-muted-foreground tabular-nums">
            {memoryOf(keptModels)}
          </span>
          {/* (it goes by steps: each is one of the amounts there are to choose) */}
          <PillSlider
            label="Memory for recent models"
            min={0}
            max={KEPT_MODELS.length - 1}
            step={1}
            stops
            value={Math.max(0, KEPT_MODELS.indexOf(keptModels))}
            onChange={(step) => change({ keptModels: KEPT_MODELS[step] })}
            className="w-auto min-w-0 flex-1"
          />
        </Row>
      </Group>
      <Group title="Conversations">
        <Row
          title="Permissions"
          // the one that is chosen, in the words the message box has for it
          detail={`${ACCESS_WORDS[access].detail}.`}
        >
          <Choice
            label="Permissions"
            value={access}
            onChange={setAccess}
            options={[
              { value: "supervised", label: "Supervised" },
              { value: "edits", label: "Edits" },
              { value: "auto", label: "Auto" },
              { value: "full", label: "Full" },
            ]}
          />
        </Row>
        <Row
          title="Earlier conversations"
          detail="Conversations idle this long are tucked under their project's card."
        >
          <Days
            label="Days before a conversation settles"
            value={settleDays}
            onChange={(days) => change({ settleDays: days })}
          />
        </Row>
        <Row
          title="Token usage"
          detail="While Claude thinks, shows about how many tokens it has used."
        >
          <Switch
            aria-label="Show token usage while Claude thinks"
            checked={thinkingTokens}
            onCheckedChange={(on) => change({ thinkingTokens: on })}
          />
        </Row>
        <Row
          title="Sounds"
          detail="Plays a sound when an agent is done, needs you, fails, or finishes a board."
        >
          <Switch
            aria-label="Play sounds"
            checked={sounds}
            onCheckedChange={(on) => {
              change({ sounds: on })
              // what they sound like, on being turned on
              if (on) play("done")
            }}
          />
        </Row>
      </Group>
      <Versions settings={settings} setSettings={setSettings} />
      <Group title="Blueprints">
        <Row title="Units" detail="The unit dimensions are shown in.">
          <Choice
            label="Units"
            value={units}
            onChange={(value) => change({ units: value })}
            options={[
              { value: "mm", label: "mm" },
              { value: "in", label: "in" },
            ]}
          />
        </Row>
      </Group>
      <Group title="Downloads">
        <Row
          title="Date in file names"
          detail={`Example: ${dated("table-clock.step")}`}
        >
          <Switch
            aria-label="Start the names of downloaded files with the date"
            checked={datedFiles}
            onCheckedChange={(on) => change({ datedFiles: on })}
          />
        </Row>
      </Group>
      <Group title="Privacy">
        <Row
          title="Usage data"
          detail={
            <>
              Sends which features you use, and nothing from your projects or
              messages.{" "}
              <a
                href="https://github.com/enclosedev/enclose/blob/main/docs/usage-data.md"
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-4"
              >
                What is sent
              </a>
            </>
          }
        >
          <Switch
            aria-label="Send usage data"
            checked={settings?.analytics !== false}
            onCheckedChange={(on) =>
              void window.cad.settings.setAnalytics(on).then(setSettings)
            }
          />
        </Row>
      </Group>
    </>
  )
}

/**
 * The versions of a project each conversation has: whether there are, how long they
 * are kept as they were left (and their turns can be taken back), how much room that
 * takes, and letting go of it all now.
 */
function Versions({
  settings,
  setSettings,
}: {
  settings: AppSettings | null
  setSettings: (settings: AppSettings) => void
}) {
  // how much room they take: null until it is measured, and while it is let go
  const [room, setRoom] = React.useState<number | null>(null)
  const [clearing, setClearing] = React.useState(false)
  const measure = React.useCallback(() => {
    void window.cad.settings.versionsRoom().then(setRoom)
  }, [])
  React.useEffect(measure, [measure])
  const days = settings?.versionsKeptDays

  return (
    <Group title="Versions">
      <Row
        title="Separate versions"
        detail="Each conversation keeps its own copy of the project."
      >
        <Switch
          aria-label="Keep a version of the project for each conversation"
          checked={settings?.versions !== false}
          onCheckedChange={(on) =>
            void window.cad.settings.setVersions(on).then(setSettings)
          }
        />
      </Row>
      <Row
        title="Clear versions after"
        detail="Unopened versions lose their saved copy and undo history. The main version is kept."
      >
        {days !== undefined && (
          <Days
            label="Days before an unopened version is cleared"
            value={days}
            min={VERSIONS_KEPT_DAYS.min}
            max={VERSIONS_KEPT_DAYS.max}
            once
            onChange={(next) =>
              void window.cad.settings
                .setVersionsKeptDays(next)
                .then((saved) => {
                  setSettings(saved)
                  // (what fewer days let go is let go meanwhile)
                  setTimeout(measure, 1500)
                })
            }
          />
        )}
      </Row>
      <Row
        title="Versions cache"
        detail={
          clearing
            ? "Clearing…"
            : room === null
              ? "Measuring…"
              : room === 0
                ? "Empty."
                : `Copies and undo history are taking ${roomOf(room)}.`
        }
      >
        {!!room && (
          <Button
            variant="outline"
            size="sm"
            disabled={clearing}
            onClick={() => {
              setClearing(true)
              void window.cad.settings
                .clearVersions()
                .then((left) => {
                  if (left !== null) setRoom(left)
                })
                .finally(() => setClearing(false))
            }}
          >
            Clear now
          </Button>
        )}
      </Row>
    </Group>
  )
}

/** The looks the window can be drawn in, in the order they are offered. */
const MODES = [
  { value: "system", label: "System", Icon: MonitorIcon },
  { value: "light", label: "Light", Icon: SunIcon },
  { value: "dark", label: "Dark", Icon: MoonIcon },
] as const

/** What a card of the settings that is chosen by its picture is drawn as. */
const PICTURED =
  "group flex w-full flex-col gap-2 rounded-2xl bg-card p-1.5 pb-2.5 ring-1 ring-foreground/10 outline-none hover:ring-foreground/25 focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:ring-2 aria-pressed:ring-primary"

/**
 * What is done to a theme from a button on its card's corner, shown with the pointer on
 * it: side by side, where there is more than one.
 */
const CORNER =
  "flex size-6 cursor-pointer items-center justify-center rounded-full bg-background/85 opacity-0 ring-1 ring-foreground/10 transition-[opacity,color,background-color] outline-none group-hover/theme:opacity-100 focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50"

/**
 * A theme, as the window would be drawn in it in the look chosen beside the section's
 * name: light and dark side by side, for the system's. Where no theme is given, it is the
 * app's own. As the app is worked on, each has a pencil on its corner, to change it, and
 * one that can be taken away a cross beside that.
 */
function ThemeCard({
  theme,
  chosen,
  onChoose,
  onRemove,
  onEdit,
}: {
  theme: Theme | null
  chosen: boolean
  onChoose: () => void
  onRemove?: () => void
  onEdit?: () => void
}) {
  const { theme: mode } = useTheme()
  const defaults = useThemes((state) => state.defaults)
  const name = theme?.name ?? defaults.name
  const palettes = React.useMemo(
    () => ({
      light: paletteOf(theme?.light, defaults.light),
      dark: paletteOf(theme?.dark, defaults.dark),
    }),
    [theme, defaults]
  )
  return (
    <div className="group/theme relative">
      <button
        type="button"
        aria-pressed={chosen}
        onClick={onChoose}
        className={PICTURED}
      >
        <span className="block overflow-hidden rounded-[0.75rem] ring-1 ring-foreground/10">
          <Miniature
            theme={mode}
            colours={previewOf(theme)}
            palettes={palettes}
          />
        </span>
        <span className="truncate px-1 text-sm text-muted-foreground group-aria-pressed:text-foreground">
          {name}
        </span>
      </button>
      <div className="absolute top-3 right-3 flex gap-1.5">
        {onEdit && (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={onEdit}
                  className={cn(
                    CORNER,
                    "hover:bg-foreground hover:text-background"
                  )}
                />
              }
            >
              <PencilIcon className="size-3" />
              <span className="sr-only">Change {name}</span>
            </TooltipTrigger>
            <TooltipContent>Change</TooltipContent>
          </Tooltip>
        )}
        {onRemove && (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={onRemove}
                  className={cn(CORNER, "hover:bg-red-600 hover:text-white")}
                />
              }
            >
              <XIcon className="size-3.5" />
              <span className="sr-only">Remove {name}</span>
            </TooltipTrigger>
            <TooltipContent>Remove</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  )
}

function Appearance() {
  const { theme: mode } = useTheme()
  const themes = useThemes((state) => state.themes)
  const chosen = useThemes((state) => state.chosen)
  const choose = useThemes((state) => state.choose)
  const remove = useThemes((state) => state.remove)
  const load = useThemes((state) => state.load)
  const setCreating = useThemes((state) => state.setCreating)
  const close = useStore((state) => state.setSettingsOpen)
  // (as they are now: one may have been written or taken away since)
  React.useEffect(() => void load(), [load])
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-sm text-muted-foreground">Theme</h2>
      <div className="grid grid-cols-3 gap-3">
        <ThemeCard
          theme={null}
          chosen={!chosen}
          onChoose={() => choose(DEFAULT_THEME)}
          onEdit={
            import.meta.env.DEV
              ? () => {
                  close(false)
                  setCreating("defaults", mode === "system" ? undefined : mode)
                }
              : undefined
          }
        />
        {themes.map((one) => (
          <ThemeCard
            key={one.id}
            theme={one}
            chosen={chosen?.id === one.id}
            onChoose={() => choose(one.id)}
            onRemove={
              import.meta.env.DEV ? () => void remove(one.id) : undefined
            }
            onEdit={
              import.meta.env.DEV
                ? () => {
                    close(false)
                    setCreating(
                      "theme",
                      mode === "system" ? undefined : mode,
                      one
                    )
                  }
                : undefined
            }
          />
        ))}
      </div>
    </section>
  )
}

/**
 * Beside the section's name: the look the window is drawn in, the system's, light or
 * dark; and, as the app is worked on, the theme creator, which the settings give way to,
 * over the whole window.
 */
function Looks() {
  const { theme, setTheme } = useTheme()
  const close = useStore((state) => state.setSettingsOpen)
  const setCreating = useThemes((state) => state.setCreating)
  return (
    <div className="flex items-center gap-2">
      <ToggleGroup
        aria-label="Mode"
        variant="outline"
        size="sm"
        spacing={2}
        value={[theme]}
        // one is always chosen: pressing the chosen one again changes nothing
        onValueChange={(picked) => {
          const next = MODES.find(
            ({ value }) => value !== theme && picked.includes(value)
          )
          if (next) setTheme(next.value)
        }}
      >
        {MODES.map(({ value, label, Icon }) => (
          <Tooltip key={value}>
            <TooltipTrigger
              render={
                <ToggleGroupItem
                  value={value}
                  aria-label={label}
                  // a circle, as the palette beside it is
                  className="size-8 min-w-0 rounded-full border-border bg-input/30 px-0 hover:bg-input/50 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/85 aria-pressed:hover:text-primary-foreground"
                />
              }
            >
              <Icon />
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>
      {import.meta.env.DEV && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="outline"
                size="icon-sm"
                className="rounded-full"
                onClick={() => {
                  close(false)
                  setCreating("theme")
                }}
              />
            }
          >
            <PaletteIcon />
            <span className="sr-only">Create a theme</span>
          </TooltipTrigger>
          <TooltipContent>Create</TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

/**
 * How fast, against the speed it comes with: said as a share of that, and set by a
 * slider that takes up what room there is beside it.
 */
function Speed({
  label,
  value,
  range,
  onChange,
}: {
  label: string
  value: number
  range: { min: number; max: number }
  onChange: (value: number) => void
}) {
  return (
    <>
      <span className="w-10 font-mono text-sm text-muted-foreground tabular-nums">
        {Math.round(value * 100)}%
      </span>
      <PillSlider
        label={label}
        min={range.min}
        max={range.max}
        step={0.05}
        value={value}
        onChange={onChange}
        className="w-auto min-w-0 flex-1"
      />
    </>
  )
}

const DRAGS: { value: Drag; label: string }[] = [
  { value: "turn", label: "Turn" },
  { value: "pan", label: "Pan" },
  { value: "zoom", label: "Zoom" },
]

/**
 * Whose buttons a mouse's are set as, in a list that opens: there are more programs than
 * stand side by side in half a row. With a button set by hand they are nobody's.
 */
function Like({
  value,
  onChange,
}: {
  value: Preset | null
  onChange: (name: Preset) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label="Mouse buttons set up like"
            // drawn as the choices under it are, and as wide
            className="w-full justify-between border-input bg-transparent hover:bg-muted"
          />
        }
      >
        {value ? PRESET_WORDS[value] : "Your own"}
        <ChevronDownIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup
          value={value ?? ""}
          onValueChange={(name) => onChange(name as Preset)}
        >
          {(Object.keys(PRESET_WORDS) as Preset[]).map((name) => (
            <DropdownMenuRadioItem key={name} value={name} closeOnClick>
              {PRESET_WORDS[name]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// Each row is in halves, what it is said in few words: there are many of them, and they
// are read down the page, the words on one side and what is chosen on the other.
function Navigation() {
  const scrolling = usePreferences((state) => state.scrolling)
  const turnSpeed = usePreferences((state) => state.turnSpeed)
  const zoomSpeed = usePreferences((state) => state.zoomSpeed)
  const wheelReversed = usePreferences((state) => state.wheelReversed)
  const pivot = usePreferences((state) => state.pivot)
  const upright = usePreferences((state) => state.upright)
  const middle = usePreferences((state) => state.middle)
  const right = usePreferences((state) => state.right)
  const shift = usePreferences((state) => state.shift)
  const ctrl = usePreferences((state) => state.ctrl)
  const change = usePreferences((state) => state.change)
  return (
    <>
      <Group title="Moving around the model">
        <Row
          halves
          title="Scrolling"
          detail="Turns on a trackpad, zooms with a wheel."
        >
          <Choice
            fill
            label="Scrolling"
            value={scrolling}
            onChange={(value) => change({ scrolling: value })}
            options={[
              { value: "auto", label: "Automatic" },
              { value: "trackpad", label: "Trackpad" },
              { value: "wheel", label: "Mouse" },
            ]}
          />
        </Row>
        <Row halves title="Turning speed" detail="How fast the view turns.">
          <Speed
            label="Turning speed"
            value={turnSpeed}
            range={TURN_SPEED}
            onChange={(value) => change({ turnSpeed: value })}
          />
        </Row>
        <Row halves title="Zoom speed" detail="How fast the view zooms.">
          <Speed
            label="Zoom speed"
            value={zoomSpeed}
            range={ZOOM_SPEED}
            onChange={(value) => change({ zoomSpeed: value })}
          />
        </Row>
        <Row
          halves
          title="Reverse the wheel"
          detail="The wheel zooms the other way."
        >
          <Switch
            aria-label="Reverse the wheel"
            checked={wheelReversed}
            onCheckedChange={(on) => change({ wheelReversed: on })}
            className="ml-auto"
          />
        </Row>
      </Group>
      <Group title="Turning">
        <Row
          halves
          title="Turn about"
          detail="What stays still as the view turns."
        >
          <Choice
            fill
            label="Turn about"
            value={pivot}
            onChange={(value) => change({ pivot: value })}
            options={[
              { value: "view", label: "View" },
              { value: "selection", label: "Selection" },
              { value: "pointer", label: "Pointer" },
            ]}
          />
        </Row>
        <Row
          halves
          title="Keep the model upright"
          detail="Turning stops straight above and below."
        >
          <Switch
            aria-label="Keep the model upright"
            checked={upright}
            onCheckedChange={(on) => change({ upright: on })}
            className="ml-auto"
          />
        </Row>
      </Group>
      <Group title="Mouse buttons">
        <Row halves title="Set up like" detail="Sets the four below to match.">
          <Like
            value={presetOf({ middle, right, shift, ctrl })}
            onChange={(name) => change(PRESETS[name])}
          />
        </Row>
        <Row
          halves
          title="Middle button"
          detail="Press the wheel and move the mouse."
        >
          <Choice
            fill
            label="Middle button"
            value={middle}
            onChange={(value) => change({ middle: value })}
            options={DRAGS}
          />
        </Row>
        <Row
          halves
          title="Right button"
          detail="Hold it down and move the mouse."
        >
          <Choice
            fill
            label="Right button"
            value={right}
            onChange={(value) => change({ right: value })}
            options={[
              { value: "turn", label: "Turn" },
              { value: "pan", label: "Pan" },
            ]}
          />
        </Row>
        <Row
          halves
          title="With Shift held"
          detail="Either button, while Shift is down."
        >
          <Choice
            fill
            label="Either button with Shift held"
            value={shift}
            onChange={(value) => change({ shift: value })}
            options={DRAGS}
          />
        </Row>
        <Row
          halves
          title="With Ctrl held"
          detail="Either button. Both keys together zoom."
        >
          <Choice
            fill
            label="Either button with Ctrl held"
            value={ctrl}
            onChange={(value) => change({ ctrl: value })}
            options={DRAGS}
          />
        </Row>
      </Group>
    </>
  )
}

const CMD = MAC ? "⌘" : "Ctrl"
const SHIFT = MAC ? "⇧" : "Shift"
/** Stands between two ways of doing the same thing: a word, where the rest are keys. */
const OR = "or"
/**
 * Opening something as a project. A Mac's picker takes files and folders alike; no other
 * system's does.
 */
const OPENS: [string, string[]][] = MAC
  ? [["Open file or folder", [CMD, "O"]]]
  : [
      ["Open file", [CMD, "O"]],
      ["Open folder", [SHIFT, CMD, "O"]],
    ]
/**
 * What is done, and with what. A third thing on a row says that there are drags with a
 * mouse's buttons that do it too: whichever have been set to, in the settings for those.
 */
const KEYS: { title: string; rows: [string, string[], Drag?][] }[] = [
  {
    title: "Views",
    rows: [
      ["Home", [CMD, "1"]],
      ["Front, back", [CMD, "2", "3"]],
      ["Top, bottom", [CMD, "4", "5"]],
      ["Right, left", [CMD, "6", "7"]],
      ["Focus on the selection", ["Space"]],
    ],
  },
  {
    title: "The model",
    rows: [
      ["Shading", ["Z"]],
      ["Parts", ["P"]],
      ["Group the selection", [CMD, "G"]],
      ["Ungroup", [SHIFT, CMD, "G"]],
      ["Grid", [SHIFT, "G"]],
      ["Section", ["S"]],
      ["Section axis", ["X", "Y", "Z"]],
      ["Explode", ["E"]],
      ["Reference", [CMD, "/"]],
      ["Isolate the selection", ["I"]],
      ["Hide the selection, or show everything", ["H"]],
      ["Blueprint", ["B"]],
      ["Blueprint sheet before, after", ["←", "→"]],
      ["PCB", [SHIFT, "P"]],
      ["Assembly", ["A"]],
      ["Inspiration Board", [SHIFT, "I"]],
      ["Search", [CMD, "F"]],
      ["Tools", ["T"]],
      ["Undo", [CMD, "Z"]],
      ["Redo", [SHIFT, CMD, "Z"]],
      ["Close, or step back", ["Esc"]],
    ],
  },
  {
    title: "PCB mode",
    rows: [
      ["Technical view", ["T"]],
      ["Its layers, top first", ["1–8"]],
      ["3D view", ["B"]],
      ["The board on a hand, in 3D", ["H"]],
      ["Schematic", ["S"]],
      ["Parts on the board", ["P"]],
      ["Search the board", [CMD, "F"]],
      ["Set views, in 3D", [CMD, "1–7"]],
      ["Exit PCB mode", ["Esc"]],
    ],
  },
  {
    title: "Inspiration Board",
    rows: [
      ["Go up to an image, or spread a group out", ["Click"]],
      ["Pin a note, on an image gone up to", ["Click"]],
      ["Add or remove an image", [SHIFT, "Click"]],
      ["Move what is selected", ["Drag"]],
      ["Select what a box takes in", ["Drag the ground"]],
      ["Group what is selected", [CMD, "G"]],
      ["Ungroup", [SHIFT, CMD, "G"]],
      ["Delete what is selected", ["Delete"]],
      ["Delete without asking", [CMD, "Delete"]],
      ["Select everything", [CMD, "A"]],
      ["Show every note", ["N"]],
      ["Organize", ["O"]],
      ["Expand all", ["E"]],
      ["Search", [CMD, "F"]],
      ["All of the board", [CMD, "1"]],
      ["Step back, or exit", ["Esc"]],
    ],
  },
  {
    title: "The app",
    rows: [
      ["New project", [CMD, "N"]],
      ...OPENS,
      ["Conversation", [CMD, "B"]],
      ["Clear the view", [CMD, "."]],
      ["Settings", [CMD, ","]],
      ["Light or dark theme", ["D"]],
    ],
  },
  {
    title: "Trackpad",
    rows: [
      ["Turn", ["Two fingers"]],
      ["Zoom", ["Pinch"]],
      ["Pan", [SHIFT, "Two fingers"]],
    ],
  },
  {
    title: "Mouse",
    rows: [
      ["Turn", [], "turn"],
      ["Zoom", ["Wheel"], "zoom"],
      ["Pan", [], "pan"],
    ],
  },
  {
    title: "Selecting",
    rows: [
      ["Select a part, or the object it belongs to", ["Click"]],
      ["Select a single part", ["Double click", OR, CMD, "Click"]],
      ["Add or remove a part", [SHIFT, "Click"]],
      ["Add a whole object", [SHIFT, "Double click"]],
      ["Select everything inside a box", ["Drag right"]],
      ["Select everything a box touches", ["Drag left"]],
      ["Add to the selection", [SHIFT, "Drag"]],
    ],
  },
]

/** A drag with a mouse's button, as the keys it is done with. */
const dragKeys = ({ button, held }: Way) => [
  ...(held === "shift" ? [SHIFT] : held === "ctrl" ? ["Ctrl"] : []),
  button === "right" ? "Right drag" : "Middle drag",
]

function Shortcuts() {
  const middle = usePreferences((state) => state.middle)
  const right = usePreferences((state) => state.right)
  const shift = usePreferences((state) => state.shift)
  const ctrl = usePreferences((state) => state.ctrl)
  const ways = waysOf({ middle, right, shift, ctrl })
  return (
    <>
      {KEYS.map((group) => (
        <Group key={group.title} title={group.title}>
          {group.rows.map(([what, keys, drag]) => {
            const all = [
              ...(keys.length > 0 ? [keys] : []),
              ...(drag ? ways[drag].map(dragKeys) : []),
            ].flatMap((way, index) => (index > 0 ? [OR, ...way] : way))
            // (a mouse may have been left with no way to do one of these)
            if (all.length === 0) return null
            return (
              <Row key={what} title={what}>
                {all.map((key, index) =>
                  key === OR ? (
                    <span key={index} className="text-xs text-muted-foreground">
                      {key}
                    </span>
                  ) : (
                    <Kbd key={index}>{key}</Kbd>
                  )
                )}
              </Row>
            )
          })}
        </Group>
      ))}
    </>
  )
}

/**
 * What of other people's code goes out with the app, and under what terms: opened in the
 * system's own reader. The app as it is worked on has it only once it has been built.
 */
function Licenses() {
  const [none, setNone] = React.useState(false)
  return (
    <Row
      title="Third-party licenses"
      detail={
        none ? "Written when the app is built (npm run build)" : undefined
      }
    >
      <button
        type="button"
        onClick={() =>
          void window.cad.settings
            .openLicenses()
            .then((opened) => setNone(!opened))
        }
        className="cursor-pointer text-sm underline underline-offset-4"
      >
        Open
      </button>
    </Row>
  )
}

/**
 * The version the app is, and beside it the button that brings it up to date: one that
 * looks for a newer version, where none is known of yet, and says what came of that;
 * then one that fetches the newer version, how far along that is, and the one that
 * starts the app again as it, as the pill at the foot of the view does (update.tsx).
 */
function Version() {
  const update = useStore((state) => state.update)
  // what the last look from here came to, until there is something newer to show
  const [looked, setLooked] = React.useState<
    "looking" | "current" | "failed" | "elsewhere" | null
  >(null)
  const look = () => {
    setLooked("looking")
    void window.cad.update
      .check()
      .then((through) =>
        setLooked(
          through === null ? "elsewhere" : through ? "current" : "failed"
        )
      )
  }
  const said =
    update.state === "available"
      ? update.failed
        ? `${update.version} did not download`
        : `${update.version} is available`
      : update.state === "none"
        ? looked === "current"
          ? "Up to date"
          : looked === "failed"
            ? "Could not check for updates"
            : looked === "elsewhere"
              ? "This copy does not update itself"
              : null
        : null
  return (
    <Row
      title="Version"
      detail={said ? `${__APP_VERSION__} · ${said}` : __APP_VERSION__}
    >
      {update.state === "none" ? (
        <Button
          variant="outline"
          size="sm"
          disabled={looked === "looking" || looked === "elsewhere"}
          onClick={look}
        >
          {looked === "looking" && <Spinner data-icon="inline-start" />}
          {looked === "looking" ? "Checking…" : "Check for updates"}
        </Button>
      ) : update.state === "available" ? (
        <Button size="sm" onClick={() => void window.cad.update.download()}>
          {update.failed ? "Try again" : `Update to ${update.version}`}
        </Button>
      ) : update.state === "downloading" ? (
        <Button variant="outline" size="sm" disabled>
          <Spinner data-icon="inline-start" />
          Downloading {Math.round(update.fraction * 100)}%
        </Button>
      ) : (
        <Button
          size="sm"
          disabled={update.state === "restarting"}
          className="bg-attention text-background hover:bg-attention/85"
          onClick={() => void window.cad.update.restart()}
        >
          {update.state === "restarting" && (
            <Spinner data-icon="inline-start" />
          )}
          {update.state === "restarting" ? "Restarting…" : "Restart to update"}
        </Button>
      )}
    </Row>
  )
}

function About() {
  return (
    <Group title="Enclose">
      <Version />
      <Row title="Website">
        <a
          href="https://enclose.dev"
          target="_blank"
          rel="noreferrer"
          className="text-sm underline underline-offset-4"
        >
          enclose.dev
        </a>
      </Row>
      <Licenses />
      <Row title="Fork it and collaborate">
        <a
          href="https://github.com/enclosedev/enclose"
          target="_blank"
          rel="noreferrer"
          className="text-sm underline underline-offset-4"
        >
          github.com/enclosedev/enclose
        </a>
      </Row>
    </Group>
  )
}

const PAGES: Record<SectionId, () => React.ReactNode> = {
  general: General,
  appearance: Appearance,
  navigation: Navigation,
  shortcuts: Shortcuts,
  providers: Providers,
  account: AccountPage,
  about: About,
}

/** What is done to all of a section, for the ones that have it: beside its name. */
const BESIDE: Partial<Record<SectionId, () => React.ReactNode>> = {
  providers: CheckAgain,
  appearance: Looks,
}

/**
 * The settings, in a panel that floats over the window from its left side: the sections
 * down the left of it, and beside them the one that is open, under its name. The app is
 * still to be seen past the panel, dimmed. Esc, the cross, or a click on the app puts
 * the settings away.
 */
export function Settings() {
  const close = useStore((state) => state.setSettingsOpen)
  const initial = useStore((state) => state.settingsSection)
  const [open, setOpen] = React.useState<SectionId>(() =>
    SECTIONS.some((item) => item.id === initial)
      ? (initial as SectionId)
      : "general"
  )
  const accountNew = useStore(
    (state) => state.account.state !== "in" && state.account.fresh
  )
  const Page = PAGES[open]
  const Beside = BESIDE[open]
  const section = SECTIONS.find((item) => item.id === open)

  React.useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      // a dialog over the settings is put away first, by itself
      if (document.querySelector(ACCOUNT_DIALOGS)) return
      // before anything under the settings hears it
      event.stopPropagation()
      event.preventDefault()
      close(false)
    }
    window.addEventListener("keydown", key, true)
    return () => window.removeEventListener("keydown", key, true)
  }, [close])

  // what is typed is the settings' from the moment they open, not the message box's
  const panel = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => panel.current?.focus(), [])

  return (
    <div className="settings fixed inset-0 z-40 text-foreground">
      <div
        aria-hidden
        className="no-drag absolute inset-0 animate-in bg-black/30 duration-200 fade-in-0 dark:bg-black/50"
        onClick={() => close(false)}
      />
      {/* (the window's own corners are the panel's on the left, where it meets its edge) */}
      <div
        ref={panel}
        role="dialog"
        aria-modal
        aria-label="Settings"
        tabIndex={-1}
        // (its words aren't selected by a drag across them, as the app's own aren't; what
        // is typed in its fields still is)
        className="no-drag absolute inset-y-0 left-0 flex w-205 max-w-full animate-in flex-col rounded-r-xl bg-background shadow-2xl ring-1 ring-foreground/10 duration-200 fade-in-0 outline-none select-none slide-in-from-left-3"
      >
        {/* room for the window's traffic lights, and something to drag it by */}
        <div className="drag h-12 shrink-0" />
        <div className="flex min-h-0 flex-1">
          {/* the mark level with the open section's name, and the sections level with
              what is under it: the first of them on a line with its first words */}
          <nav className="flex w-41.25 shrink-0 flex-col items-start pt-2.75 pl-7.5">
            <div
              className="mb-7.75 flex h-8 items-center"
              style={{ marginLeft: -LOGO_INSET }}
            >
              <Logo size={LOGO_SIZE} />
            </div>
            {SECTIONS.map(({ id, label }) => (
              // Account is marked new where this computer has never been signed in on.
              // (Taken out in a release to come, once accounts are new to nobody.)
              <button
                key={id}
                type="button"
                aria-current={open === id ? "page" : undefined}
                onClick={() => setOpen(id)}
                className={cn(
                  "flex h-5.75 items-center rounded-sm text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  open === id
                    ? "text-foreground"
                    : "text-muted-foreground/75 hover:text-foreground"
                )}
              >
                {label}
                {id === "account" && accountNew && (
                  <span className="ml-1.5 inline-flex items-center rounded-full bg-amber-950/50 px-1.5 py-1 text-[9px] leading-none font-semibold tracking-wide text-amber-400">
                    NEW
                  </span>
                )}
              </button>
            ))}
          </nav>
          {/* each section is read from its top, and goes up out of sight softly; it is
              let out to the left by as much as it is padded there, so the rings round its
              cards and controls aren't cut off at their left edge */}
          <main
            key={open}
            className="-ml-1 min-w-0 flex-1 overflow-y-auto mask-t-from-[calc(100%-0.625rem)] pr-12 pl-1"
          >
            <div className="flex flex-col gap-8 pt-2.75 pb-10">
              <div className="flex items-center justify-between gap-4">
                <h1 className="px-0.5 text-2xl font-medium">
                  {section?.label}
                </h1>
                {Beside && <Beside />}
              </div>
              <Page />
            </div>
          </main>
        </div>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={() => close(false)}
                className="absolute bottom-3 left-4 flex size-9 items-center justify-center rounded-full bg-muted outline-none hover:bg-foreground/15 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
            }
          >
            <XIcon
              className="size-5.5"
              absoluteStrokeWidth
              strokeWidth={1.25}
            />
            <span className="sr-only">Close settings</span>
          </TooltipTrigger>
          <TooltipContent side="right" className="has-data-[slot=kbd]:pr-2.5">
            Close
            <Kbd>Esc</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}
