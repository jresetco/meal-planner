/**
 * Marks recipes that come from the Paprika app: a red can with a chili, drawn for
 * this app on lucide's grid. It keeps its own colors, unlike the other icons.
 */
import { createLucideIcon } from 'lucide-react'

const RED = '#c8200c'

export const PaprikaCanIcon = createLucideIcon('paprika-can', [
  ['path', { d: 'M2 6v11.5a5 5 0 0 0 5 5h10a5 5 0 0 0 5-5V6z', fill: RED, stroke: 'none', key: 'can' }],
  ['rect', { x: '2', y: '1.5', width: '20', height: '8.5', rx: '4.2', fill: '#b4bcc2', stroke: 'none', key: 'rim' }],
  ['rect', { x: '3.2', y: '2.4', width: '17.6', height: '6.3', rx: '3.1', fill: '#878f95', stroke: 'none', key: 'lid' }],
  ['ellipse', { cx: '12', cy: '5.3', rx: '3.3', ry: '2', fill: '#6b7379', stroke: '#d3d9dd', strokeWidth: '1', key: 'ring' }],
  ['circle', { cx: '12', cy: '15.8', r: '5.5', fill: '#fcc419', stroke: 'none', key: 'label' }],
  ['path', {
    d: 'M7.4 14.3c1.4.7 2.8.3 4-.6 1.3-1 3-1.5 4-.4 1 1.2 0 3.3-1.9 4-2.7 1-5.6-.3-6.1-3z',
    fill: RED, stroke: 'none', key: 'chili',
  }],
  ['path', { d: 'M15.4 13.2c.7-.2 1.2-.8 1.3-1.7', stroke: '#166534', strokeWidth: '1.2', key: 'stem' }],
])
