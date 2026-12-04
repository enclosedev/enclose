// An Enclose file: the projects of a group in one file (electron/enclose-file.ts makes
// and reads them). What it is called is all that is known of one here.

/** What an Enclose file's name ends in. */
export const ENCLOSE_ENDING = ".enclose"

/** Whether a file is called as an Enclose file is. */
export const isEncloseFile = (file: string) =>
  file.toLowerCase().endsWith(ENCLOSE_ENDING)
