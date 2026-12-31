import type { StoreSection } from '../data/types'

/** What can be done with an item of the list besides checking it off. */
export interface ItemActions {
  /** The menu or the section picker was opened or closed. While it is open, the row must not change or leave. */
  onMenu: (isOpen: boolean) => void
  /**
   * Starts merging the item with another one. Left out, no such action is shown.
   * It decides where the focus goes, and gives it back to `menu-<row key>` in the end.
   */
  onMerge?: () => void
  onEdit: () => void
  onMove: (section: StoreSection) => void
  onKeep: () => void
  onHide: () => void
  onAlwaysHide: () => void
  /** The household already buys it regularly. */
  isRecurring: boolean
  /** It was made a recurring buy from this trip, so `onRecurring` takes that back. */
  canUndoRecurring: boolean
  onRecurring: () => void
}

/** The words for each action, in the menu and as the tooltip of its icon. */
export const ACTION_LABELS = {
  merge: 'Merge with another item',
  edit: 'Edit name or amount',
  move: 'Move to section',
  keep: 'Keep until bought',
  hide: 'Hide from this trip',
  'hide-always': 'Always hide (add to pantry staples)',
  recurring: 'Add to recurring buys',
}

export type ActionName = keyof typeof ACTION_LABELS

export const MOVE_NOTE = 'Remembered for next time.'
