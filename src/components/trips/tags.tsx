import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Line } from './data/types'
import { lineStatus } from './trip-view'

const TONES = {
  neutral: 'bg-secondary text-secondary-foreground',
  ok: 'bg-green-100 text-green-800',
  info: 'bg-blue-100 text-blue-800',
  warn: 'bg-amber-100 text-amber-900',
  bad: 'bg-red-100 text-red-800',
}
export type TagTone = keyof typeof TONES

/** A small label beside a name. */
export function Tag({ tone = 'neutral', className, children, ...props }: {
  tone?: TagTone
  className?: string
  children: ReactNode
  'data-testid'?: string
}) {
  return (
    <span className={cn('inline-block rounded-md px-2 py-0.5 text-xs font-medium', TONES[tone], className)} {...props}>
      {children}
    </span>
  )
}

/** How a review line was resolved: Matched, Manual entry, Pick one or Unmatched. */
export function StatusBadge({ line, index }: { line: Line; index: number }) {
  const { label, tone } = lineStatus(line)
  return <Tag tone={tone} data-testid={`row-status-${index}`}>{label}</Tag>
}
