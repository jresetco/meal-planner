'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Infinity as InfinityIcon, ListChecks, MoreHorizontal, ShoppingCart } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BOTTOM_NAV, currentTab } from './nav'

const ICONS = { list: ListChecks, universal: InfinityIcon, trips: ShoppingCart, more: MoreHorizontal }

/** The navigation of a phone. Everything without a tab of its own is on the More page. */
export function BottomNav() {
  const tab = currentTab(usePathname())
  return (
    <nav
      aria-label="Main"
      data-testid="bottom-nav"
      // The lock of the grocery list takes its place.
      className="flex shrink-0 border-t bg-white px-1 pb-[env(safe-area-inset-bottom)] in-[body:has([data-pocket-lock])]:hidden md:hidden print:hidden"
    >
      {BOTTOM_NAV.map(({ id, name, href }) => {
        const Icon = ICONS[id]
        const isCurrent = id === tab
        return (
          <Link
            key={id}
            href={href}
            data-testid={`bottom-nav-${id}`}
            aria-current={isCurrent ? 'page' : undefined}
            className={cn(
              'flex h-14 min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-lg text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              isCurrent ? 'font-semibold text-green-800' : 'font-medium text-gray-600'
            )}
          >
            <Icon aria-hidden className="h-6 w-6" />
            {name}
          </Link>
        )
      })}
    </nav>
  )
}
