/**
 * The app's two signs for what the household keeps or always buys. Use these
 * wherever pantry staples or recurring buys appear. The arrows of recurring buys
 * also stand on the sync and regenerate buttons outside the trip screens, so
 * don't use them for syncing on a trip.
 */
import { createLucideIcon, RefreshCw } from 'lucide-react'

/** A pantry staple: a cabinet with two doors. Lucide has none, so it is drawn on lucide's grid. */
export const PantryIcon = createLucideIcon('pantry-cabinet', [
  ['rect', { x: '4', y: '3', width: '16', height: '18', rx: '2', key: 'cabinet' }],
  ['path', { d: 'M12 3v18', key: 'doors' }],
  ['path', { d: 'M9 11v2', key: 'left-handle' }],
  ['path', { d: 'M15 11v2', key: 'right-handle' }],
])

/** A recurring buy. */
export const RecurringIcon = RefreshCw
