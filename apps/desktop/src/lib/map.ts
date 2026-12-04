// What the buttons beside the project map reach it by (see components/map): it is the
// map that knows where its camera is, and what all of it is.
import { create } from "zustand"

export const useMap = create<{
  /** Show all of the map, while it is up: what a double click on its ground does too. */
  showAll: (() => void) | null
}>(() => ({ showAll: null }))
