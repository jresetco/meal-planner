'use client'

import Link from 'next/link'
import { ArrowUpDown, ChevronRight, LogOut, Plus, type LucideIcon } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { NAV_ICONS } from './icons'
import { MORE_NAV, PLANNER_NAV, type NavItem } from './nav'
import { SignOutDialog } from './sign-out-dialog'
import { useSignOut } from './use-sign-out'

const ICONS: Record<string, LucideIcon> = { ...NAV_ICONS, '/trips/new': Plus, '/settings/section-order': ArrowUpDown }

const ROW =
  'flex min-h-13 w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

/** Every page that has no tab in the bottom navigation. */
export function MoreLinks() {
  const { signOut, dialog } = useSignOut()

  const links = (items: NavItem[]) => (
    <Card className="overflow-hidden">
      <ul className="divide-y">
        {items.map(({ name, href, testId }) => {
          const Icon = ICONS[href]
          return (
            <li key={href}>
              <Link href={href} data-testid={testId.replace('nav-', 'more-')} className={ROW}>
                <Icon aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground" />
                <span className="flex-1">{name}</span>
                <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight md:text-2xl">More</h1>
        <p className="mt-1 text-sm text-muted-foreground">These pages are easiest to use on a computer.</p>
      </div>
      {links(MORE_NAV)}
      <h2 className="pt-2 font-semibold">Planner</h2>
      {links(PLANNER_NAV)}
      <Card className="overflow-hidden">
        <button type="button" data-testid="more-sign-out" onClick={signOut} className={ROW}>
          <LogOut aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground" />
          Sign out
        </button>
      </Card>
      <SignOutDialog {...dialog} />
    </div>
  )
}
