// The boards plugged in that the user said are none of a project's (see
// `MapProject.ignored`): kept in the app's own data, by project, and not in the
// project's folder, which holds one conversation's version at a time. What is said of a
// board stays said whichever version the folder holds, and whatever turn is undone.
import fs from "node:fs"

import { writeWhole } from "./atomic"

type Kept = Record<string, string[]>

export class Ignored {
  private readonly file: string

  constructor(file: string) {
    this.file = file
  }

  private read(): Kept {
    try {
      const read = JSON.parse(fs.readFileSync(this.file, "utf8")) as unknown
      if (!read || typeof read !== "object" || Array.isArray(read)) return {}
      return Object.fromEntries(
        Object.entries(read).map(([project, keys]) => [
          project,
          Array.isArray(keys)
            ? keys.filter((key): key is string => typeof key === "string")
            : [],
        ])
      )
    } catch {
      return {}
    }
  }

  /** The boards ignored in a project, by `ignoreKey`. */
  of(project: string): string[] {
    return this.read()[project] ?? []
  }

  /** Ignore a board in a project, or show it there again. */
  set(project: string, key: string, ignore: boolean) {
    const kept = this.read()
    const had = (kept[project] ?? []).filter((one) => one !== key)
    const now = ignore ? [...had, key] : had
    if (now.length > 0) kept[project] = now
    else delete kept[project]
    writeWhole(this.file, `${JSON.stringify(kept, null, 2)}\n`)
  }
}
