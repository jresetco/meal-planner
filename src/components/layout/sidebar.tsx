'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
  Calendar,
  ChefHat,
  Home,
  Infinity as InfinityIcon,
  ListChecks,
  LogOut,
  Menu,
  Puzzle,
  Settings,
  ShoppingCart,
  Sparkles,
  Utensils,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { isCurrentPage, PLANNER_NAV, TRIP_NAV, type NavItem } from './nav'

const ICONS: Record<string, LucideIcon> = {
  '/': ShoppingCart,
  '/universal': InfinityIcon,
  '/recipes': ChefHat,
  '/simple-meals': Utensils,
  '/settings': Settings,
  '/plans': Calendar,
  '/meal-components': Puzzle,
  '/grocery': ListChecks,
  '/dashboard': Home,
}

export function Sidebar() {
  const pathname = usePathname()
  const router = useRouter()
  // Only matters on narrow screens, where the links are behind a menu button.
  const [isOpen, setIsOpen] = useState(false)

  const handleSignOut = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' })
    } finally {
      router.replace('/auth/login')
      router.refresh()
    }
  }

  const link = (item: NavItem) => {
    const isActive = isCurrentPage(pathname, item.href)
    const Icon = ICONS[item.href]
    return (
      <Link
        key={item.href}
        href={item.href}
        data-testid={item.testId}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => setIsOpen(false)}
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
    <div className="flex max-h-screen w-full shrink-0 flex-col bg-gray-900 text-white md:h-full md:w-64 print:hidden">
      {/* Logo */}
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-gray-800 px-4 md:h-16 md:px-6">
        <Sparkles className="h-6 w-6 text-green-400" />
        <span className="flex-1 text-xl font-bold">MealPlanner</span>
        <button
          type="button"
          data-testid="nav-menu-btn"
          aria-label={isOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={isOpen}
          aria-controls="main-nav"
          onClick={() => setIsOpen(!isOpen)}
          className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-400 md:hidden"
        >
          {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      <div id="main-nav" className={cn('min-h-0 flex-1 flex-col md:flex', isOpen ? 'flex' : 'hidden')}>
        {/* Navigation */}
        <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {TRIP_NAV.map(link)}
          <h2 className="px-3 pb-1 pt-5 text-xs font-semibold text-gray-400">Planner</h2>
          {PLANNER_NAV.map(link)}
        </nav>

        {/* User section */}
        <div className="border-t border-gray-800 p-4">
          <Button
            variant="ghost"
            onClick={handleSignOut}
            className="w-full justify-start gap-3 text-gray-400 hover:text-white"
          >
            <LogOut className="h-5 w-5" />
            Sign Out
          </Button>
        </div>
      </div>
    </div>
  )
}
