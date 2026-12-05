// An Enclose file: the projects of a group in one file (electron/enclose-file.ts makes
// and reads them). What it is called is all that is known of one here.

/** What an Enclose file's name ends in. */
export const ENCLOSE_ENDING = ".enclose"

/** Whether a file is called as an Enclose file is. */
export const isEncloseFile = (file: string) =>
  file.toLowerCase().endsWith(ENCLOSE_ENDING)

/**
 * The file in an Enclose file that says what is in it: first in the archive, or at the
 * top of a group's package (electron/packages.ts), which is the same unpacked.
 */
export const INDEX_FILE = "enclose-file.json"
/** Which way of writing one this is: one of a later way is not read as this one. */
export const INDEX_FORMAT = 1

/** What an Enclose file, or a package, says it holds. */
export type EncloseIndex = {
  format: number
  /** the group's name, where it has one of its own */
  group: string | null
  /** in the order the group lists them; `id` is what the others' links know it by */
  projects: { id: string; name: string; folder: string }[]
}
