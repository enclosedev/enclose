// Where Blender is on this computer, for a Blender file of a model to be made with it
// (the Download menu's Blender, which an agent makes the file for): the app's own
// place for it on a Mac, or a `blender` on the PATH, or where Linux's packages put it.
// And the file moved to where the user picked, once it is made.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

/** Where Blender's program is looked for, before the PATH. */
function placesFor(platform: NodeJS.Platform, home: string): string[] {
  if (platform === "darwin")
    return [
      "/Applications/Blender.app/Contents/MacOS/Blender",
      path.join(home, "Applications/Blender.app/Contents/MacOS/Blender"),
    ]
  if (platform === "win32") return []
  return [
    "/snap/bin/blender",
    "/var/lib/flatpak/exports/bin/org.blender.Blender",
    path.join(home, ".local/share/flatpak/exports/bin/org.blender.Blender"),
  ]
}

const runnable = (at: string) => {
  try {
    fs.accessSync(at, fs.constants.X_OK)
    return fs.statSync(at).isFile()
  } catch {
    return false
  }
}

/** Blender's program, where it is found; null where it is not on this computer. */
export function findBlender(
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
  searched: string = process.env.PATH ?? ""
): string | null {
  const onPath = searched
    .split(path.delimiter)
    .filter(Boolean)
    .map((folder) => path.join(folder, "blender"))
  return [...placesFor(platform, home), ...onPath].find(runnable) ?? null
}

/**
 * Move a file to where it is wanted, over what is there of that name: as one rename on
 * the same disk, or copied and then taken away from where it was, onto another.
 */
export async function moveFile(from: string, to: string): Promise<void> {
  try {
    await fs.promises.rename(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error
    await fs.promises.copyFile(from, to)
    await fs.promises.unlink(from)
  }
}
