// Settings, Account: every project, by its group, to be shown on the sidebar or hidden
// from it, or deleted for good; and those on Enclose Cloud alone, to be downloaded.
import * as React from "react"
import { Checkbox } from "@base-ui/react/checkbox"
import { Dialog } from "@base-ui/react/dialog"
import {
  CheckIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FolderIcon,
  Trash2Icon,
} from "lucide-react"

import { NEW_GROUP, type CloudProject, type Project } from "@shared/api"
import { sizeOf } from "@/components/account"
import { Group } from "@/components/setting"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { MAC } from "@/lib/platform"
import { useStore } from "@/lib/store"

/** A project as this list has it: here, or on Enclose Cloud alone (`project` null). */
type Listed = {
  id: string
  name: string
  /** what this computer has of it; null for one on Enclose Cloud alone */
  project: Project | null
  /** how much its backup takes; null where it has none (or it can't be said) */
  bytes: number | null
}

/** The projects here by their groups, in the sidebar's order, hidden ones and all. */
function useGroups() {
  const shown = useStore((state) => state.projects)
  const missing = useStore((state) => state.missing)
  const hidden = useStore((state) => state.hidden)
  return React.useMemo(() => {
    const groups: { group: Project["group"]; projects: Project[] }[] = []
    for (const project of [...shown, ...missing, ...hidden]) {
      const at = groups.find(({ group }) => group.id === project.group.id)
      if (at) at.projects.push(project)
      else groups.push({ group: project.group, projects: [project] })
    }
    return groups
  }, [shown, missing, hidden])
}

/**
 * What Enclose Cloud has, signed in: each project's backup, and those on it alone.
 * Asked again each time a backup is done (`at`), and after each one deleted.
 */
function useCloud(signedIn: boolean, at: number | null) {
  const [cloud, setCloud] = React.useState<CloudProject[] | null>(null)
  const [asked, setAsked] = React.useState(0)
  React.useEffect(() => {
    if (!signedIn) return
    let live = true
    void window.cad.cloud.projects().then((listed) => {
      if (live) setCloud(listed)
    })
    return () => {
      live = false
    }
  }, [signedIn, at, asked])
  // (signed out, what was had of it is not)
  return { cloud: signedIn ? cloud : null, again: () => setAsked((n) => n + 1) }
}

/** What is to be deleted, asked about first: one project, or a whole group. */
type Deleting = {
  projects: Listed[]
  /** the group, where all of it goes */
  group: string | null
}

/**
 * Settings, Account: the projects, by group as on the sidebar. Each, and each group, is
 * shown there or hidden from it (the eye), which changes nothing else of it; shown in
 * its folder; or deleted for good, which is asked about first. Signed in, each says how
 * much its backup takes, and those on Enclose Cloud that are not on this computer are
 * listed after, to be downloaded.
 */
export function YourProjects() {
  const account = useStore((state) => state.account)
  const signedIn = account.state === "in"
  const at = account.state === "in" ? (account.backup?.at ?? null) : null
  const groups = useGroups()
  const { cloud, again } = useCloud(signedIn, at)
  const [deleting, setDeleting] = React.useState<Deleting | null>(null)

  const bytes = new Map(cloud?.map((one) => [one.id, one.bytes]) ?? [])
  const here = new Set(
    groups.flatMap(({ projects }) => projects.map((p) => p.id))
  )
  const notHere = (cloud ?? []).filter((one) => !one.here && !here.has(one.id))
  if (groups.length === 0 && notHere.length === 0) return null

  const listed = (project: Project): Listed => ({
    id: project.id,
    name: project.name,
    project,
    bytes: bytes.get(project.id) ?? null,
  })
  return (
    <>
      <Group title="Projects">
        {groups.map(({ group, projects }) => (
          <ProjectGroup
            key={group.id}
            group={group}
            projects={projects.map(listed)}
            signedIn={signedIn}
            onDelete={setDeleting}
          />
        ))}
      </Group>
      {notHere.length > 0 && (
        <NotHere
          projects={notHere.map((one) => ({
            id: one.id,
            name: one.name,
            project: null,
            bytes: one.bytes,
          }))}
          onDelete={setDeleting}
        />
      )}
      {deleting && (
        <DeleteDialog
          deleting={deleting}
          signedIn={signedIn}
          onClose={(deleted) => {
            setDeleting(null)
            if (deleted) again()
          }}
        />
      )}
    </>
  )
}

/** How much backups take, together: null where none of them has one. */
function total(projects: Listed[]): number | null {
  const kept = projects.filter((one) => one.bytes !== null)
  return kept.length
    ? kept.reduce((sum, one) => sum + (one.bytes ?? 0), 0)
    : null
}

/**
 * A group's heading, with what can be done with all of it, lined up with what can be
 * done with each of its projects, under it.
 */
function ProjectGroup({
  group,
  projects,
  signedIn,
  onDelete,
}: {
  group: Project["group"]
  projects: Listed[]
  signedIn: boolean
  onDelete: (deleting: Deleting) => void
}) {
  const shared = useStore((state) => Boolean(state.shares.shares[group.id]))
  const allHidden = projects.every((one) => one.project?.hidden)
  const name = group.name ?? NEW_GROUP
  return (
    <div className="flex flex-col gap-1 px-4 py-3">
      <div className="flex h-10 items-center gap-1 pr-2">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate text-sm font-medium">{name}</span>
          {shared && (
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              Shared
            </span>
          )}
        </span>
        <Actions
          size={signedIn ? sizeSaid(total(projects)) : null}
          what="group"
          name={name}
          hidden={allHidden}
          onHide={() =>
            void window.cad.projects.hide(
              projects.map((one) => one.id),
              !allHidden
            )
          }
          onDelete={() => onDelete({ projects, group: group.id })}
        />
      </div>
      <ul className="flex flex-col gap-1">
        {projects.map((one) => (
          <li
            key={one.id}
            className="flex min-h-12 items-center gap-1 rounded-xl bg-muted/40 py-1.5 pr-2 pl-3"
          >
            <Name listed={one} />
            <Actions
              size={signedIn ? sizeSaid(one.bytes) : null}
              what="project"
              name={one.name}
              hidden={Boolean(one.project?.hidden)}
              onHide={() =>
                void window.cad.projects.hide([one.id], !one.project?.hidden)
              }
              onShow={
                one.project && !one.project.missing
                  ? () => void window.cad.projects.showInFolder(one.id)
                  : undefined
              }
              onDelete={() => onDelete({ projects: [one], group: null })}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** How much a backup takes, as said beside it. */
const sizeSaid = (bytes: number | null) =>
  bytes !== null ? sizeOf(bytes) : "Not backed up"

/** A project's name, and under it whether it is hidden, or its folder gone. */
function Name({ listed }: { listed: Listed }) {
  const said = [
    ...(listed.project?.missing ? ["Folder not found"] : []),
    ...(listed.project?.hidden ? ["Hidden"] : []),
  ].join(" · ")
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span
        className={
          said ? "truncate text-sm text-muted-foreground" : "truncate text-sm"
        }
      >
        {listed.name}
      </span>
      {said && (
        <span className="truncate text-xs text-muted-foreground">{said}</span>
      )}
    </span>
  )
}

/**
 * What can be done with a project or a group, the same in the same places down the
 * list: how much its backup takes, the eye (or downloading it, for one not here),
 * showing it in its folder (a project's alone; a gap kept for it on a group's), and
 * deleting it.
 */
function Actions({
  size,
  what,
  name,
  hidden,
  onHide,
  onShow,
  onDownload,
  onDelete,
}: {
  /** null signed out, where nothing is backed up */
  size: string | null
  what: "project" | "group"
  name: string
  hidden?: boolean
  onHide?: () => void
  onShow?: () => void
  onDownload?: () => void
  onDelete: () => void
}) {
  return (
    <>
      {size !== null && (
        <span className="w-24 shrink-0 pr-1 text-right text-xs text-muted-foreground tabular-nums">
          {size}
        </span>
      )}
      {onDownload ? (
        <Icon said="Download" name={name} onClick={onDownload}>
          <DownloadIcon />
        </Icon>
      ) : (
        <Icon
          said={hidden ? `Show ${what}` : `Hide ${what}`}
          name={name}
          pressed={!hidden}
          onClick={onHide}
        >
          {hidden ? <EyeOffIcon /> : <EyeIcon />}
        </Icon>
      )}
      {onShow ? (
        <Icon
          said={MAC ? "Show in Finder" : "Show in folder"}
          name={name}
          onClick={onShow}
        >
          <FolderIcon />
        </Icon>
      ) : (
        <span aria-hidden className="size-8 shrink-0" />
      )}
      <Icon
        said={what === "group" ? "Delete group…" : "Delete project…"}
        name={name}
        destructive
        onClick={onDelete}
      >
        <Trash2Icon />
      </Icon>
    </>
  )
}

/** One of those, as an icon, saying what it does when pointed at. */
function Icon({
  said,
  name,
  pressed,
  destructive,
  onClick,
  children,
}: {
  said: string
  name: string
  pressed?: boolean
  destructive?: boolean
  onClick?: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip disableHoverablePopup>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-pressed={pressed}
            className={
              destructive
                ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20"
                : "text-muted-foreground"
            }
            onClick={onClick}
          />
        }
      >
        {children}
        <span className="sr-only">
          {said.replace("…", "")}: {name}
        </span>
      </TooltipTrigger>
      <TooltipContent>{said}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The projects on Enclose Cloud that are not on this computer (as on a new one, signed in
 * to the account, or deleted here some other way): each brought back here at a click,
 * into a folder of its own where new projects go, or deleted from Enclose Cloud too.
 */
function NotHere({
  projects,
  onDelete,
}: {
  projects: Listed[]
  onDelete: (deleting: Deleting) => void
}) {
  const restore = (ids: string[]) => void window.cad.cloud.restore(ids)
  return (
    <Group
      title={
        <>
          <span className="flex-1">Not on this computer</span>
          {projects.length > 1 && (
            <Button
              variant="ghost"
              size="xs"
              className="-my-1"
              onClick={() => restore(projects.map((one) => one.id))}
            >
              Download all
            </Button>
          )}
        </>
      }
    >
      <ul className="flex flex-col gap-1 px-4 py-3">
        {projects.map((one) => (
          <li
            key={one.id}
            className="flex min-h-12 items-center gap-1 rounded-xl bg-muted/40 py-1.5 pr-2 pl-3"
          >
            <Name listed={one} />
            <Actions
              size={sizeSaid(one.bytes)}
              what="project"
              name={one.name}
              onDownload={() => restore([one.id])}
              onDelete={() => onDelete({ projects: [one], group: null })}
            />
          </li>
        ))}
      </ul>
    </Group>
  )
}

/**
 * Deleting a project, or a whole group, for good, asked first: each thing that goes is
 * said, with a box to tick, and it is deleted only once every one is (the folders to the
 * Trash, the conversations and the secrets kept for firmware, the backups on Enclose
 * Cloud, and them from their group's share page).
 */
function DeleteDialog({
  deleting,
  signedIn,
  onClose,
}: {
  deleting: Deleting
  signedIn: boolean
  /** `deleted`, where they were */
  onClose: (deleted: boolean) => void
}) {
  const { projects, group } = deleting
  // (one project, alone or a group's only one, is said of as one)
  const one = projects.length === 1
  const first = projects[0]
  const groupId = group ?? first.project?.group.id ?? null
  const share = useStore((state) =>
    groupId ? state.shares.shares[groupId] : undefined
  )
  const groupName = useStore((state) => {
    const found = [...state.projects, ...state.missing, ...state.hidden].find(
      (p) => p.group.id === groupId
    )
    return found?.group.name ?? NEW_GROUP
  })
  // (the others of its group, whose share page is published again without them)
  const others = useStore((state) =>
    groupId
      ? [...state.projects, ...state.missing, ...state.hidden].filter(
          (p) =>
            p.group.id === groupId && !projects.some((one) => one.id === p.id)
        ).length
      : 0
  )
  // (what is kept for firmware is asked for: the list does not have it)
  const [secrets, setSecrets] = React.useState(0)
  React.useEffect(() => {
    let live = true
    void Promise.all(
      projects
        .filter((one) => one.project && !one.project.missing)
        .map((one) =>
          window.cad.secrets
            .list(one.id)
            .then(({ kept }) => kept.length)
            .catch(() => 0)
        )
    ).then((each) => live && setSecrets(each.reduce((a, b) => a + b, 0)))
    return () => {
      live = false
    }
  }, [projects])

  const folders = projects.filter(
    (one) => one.project && !one.project.missing
  ).length
  const conversations = projects.reduce(
    (n, one) => n + (one.project?.conversations.length ?? 0),
    0
  )
  const backups = signedIn ? total(projects) : null
  const goes = [
    ...(folders > 0
      ? [
          folders === 1
            ? `${one ? "Its" : "The"} folder is moved to the Trash.`
            : `${folders} folders are moved to the Trash.`,
        ]
      : []),
    ...(conversations + secrets > 0
      ? [
          `${one ? "Its " : ""}${[
            ...(conversations > 0
              ? [count(conversations, "conversation")]
              : []),
            ...(secrets > 0 ? [count(secrets, "firmware secret")] : []),
          ].join(
            " and "
          )} ${conversations + secrets === 1 ? "is" : "are"} deleted.`,
        ]
      : []),
    ...(backups !== null
      ? [
          one
            ? `Its ${sizeOf(backups)} backup is deleted from Enclose Cloud.`
            : `${sizeOf(backups)} of backups are deleted from Enclose Cloud.`,
        ]
      : []),
    ...(share && !share.takenDown
      ? [
          others > 0
            ? `${one ? "It's" : "They're"} taken off the “${groupName}” share page.`
            : `The “${groupName}” share page is taken down.`,
        ]
      : []),
  ]
  // (with nothing of them anywhere but the list, they still go from Enclose)
  if (goes.length === 0)
    goes.push(one ? "It's taken off Enclose." : "They're taken off Enclose.")

  const [ticked, setTicked] = React.useState<Set<number>>(new Set())
  const [working, setWorking] = React.useState(false)
  const [trouble, setTrouble] = React.useState<string | null>(null)
  const ready = goes.every((_, at) => ticked.has(at))
  const title = group ? groupName : first.name
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => !open && !working && onClose(false)}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-150 dark:bg-black/60 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <Dialog.Popup
          data-slot="delete-project"
          aria-label={`Delete ${title}`}
          className="no-drag fixed top-1/2 left-1/2 z-50 flex w-96 -translate-1/2 flex-col gap-4 rounded-3xl bg-card px-6 pt-6 pb-5 shadow-2xl ring-1 ring-foreground/10 duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0"
        >
          <div className="flex flex-col gap-1.5">
            <Dialog.Title className="text-base font-semibold text-balance">
              {group ? `Delete the group “${title}”?` : `Delete “${title}”?`}
            </Dialog.Title>
            <Dialog.Description className="text-sm text-balance text-muted-foreground">
              This can't be undone. Tick each to confirm.
            </Dialog.Description>
          </div>
          <ul className="flex flex-col divide-y divide-border/60 rounded-2xl ring-1 ring-foreground/10">
            {goes.map((said, at) => (
              <li key={said}>
                <label className="flex cursor-pointer items-start gap-3 px-3.5 py-3 text-sm">
                  <Checkbox.Root
                    checked={ticked.has(at)}
                    disabled={working}
                    onCheckedChange={(checked) => {
                      const next = new Set(ticked)
                      if (checked) next.add(at)
                      else next.delete(at)
                      setTicked(next)
                    }}
                    className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[5px] border border-input bg-input/30 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 data-checked:border-destructive data-checked:bg-destructive data-checked:text-white"
                  >
                    <Checkbox.Indicator>
                      <CheckIcon className="size-3" strokeWidth={3} />
                    </Checkbox.Indicator>
                  </Checkbox.Root>
                  <span className="text-balance">{said}</span>
                </label>
              </li>
            ))}
          </ul>
          {trouble && (
            <p role="alert" className="text-sm text-balance text-destructive">
              {trouble}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={working}
              onClick={() => onClose(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!ready || working}
              onClick={async () => {
                setWorking(true)
                setTrouble(null)
                const failed = await window.cad.projects.delete(
                  projects.map((one) => one.id)
                )
                setWorking(false)
                if (failed) setTrouble(failed)
                else onClose(true)
              }}
            >
              {working && <Spinner />}
              {group ? "Delete group" : "Delete project"}
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** "1 conversation", "3 conversations" */
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
