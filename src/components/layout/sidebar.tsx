'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { LogOut, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NAV_ICONS } from './icons'
import { isCurrentPage, PLANNER_NAV, TRIP_NAV, type NavItem } from './nav'
import { SignOutDialog } from './sign-out-dialog'
import { useSignOut } from './use-sign-out'

/** The navigation from the `md` width up. Phones have `BottomNav`. */
export function Sidebar() {
  const pathname = usePathname()
  const { signOut, dialog } = useSignOut()

  const link = (item: NavItem) => {
    const isActive = isCurrentPage(pathname, item.href)
    const Icon = NAV_ICONS[item.href]
    return (
      <Link
        key={item.href}
        href={item.href}
        data-testid={item.testId}
        aria-current={isActive ? 'page' : undefined}
        className={cn(
          'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-400',
          isActive ? 'bg-gray-800 text-white' : 'text-gray-400 hover:bg-gray-800 hover:text-white'
        )}
      >
        <Icon className="h-5 w-5" />
        {item.name}
      </Link>
    )
  }

  return (
    // The inset is the notch of a phone held sideways; elsewhere it is 0.
    <div className="hidden h-full w-[calc(16rem+env(safe-area-inset-left))] shrink-0 flex-col bg-gray-900 pl-[env(safe-area-inset-left)] text-white md:flex print:hidden">
      {/* Logo */}
      <div className="flex h-16 shrink-0 items-center gap-2 border-b border-gray-800 px-6">
        <Sparkles className="h-6 w-6 text-green-400" />
        <span className="flex-1 text-xl font-bold">MealPlanner</span>
      </div>

      {/* Navigation */}
      <nav aria-label="Main" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {TRIP_NAV.map(link)}
        <h2 className="px-3 pb-1 pt-5 text-xs font-semibold text-gray-400">Planner</h2>
        {PLANNER_NAV.map(link)}
      </nav>

      {/* User section */}
      <div className="border-t border-gray-800 p-4">
        <Button
          variant="ghost"
          onClick={signOut}
          className="w-full justify-start gap-3 text-gray-400 hover:text-white"
        >
          <LogOut className="h-5 w-5" />
          Sign Out
        </Button>
        <SignOutDialog {...dialog} />
      </div>
    </div>
  )
}
