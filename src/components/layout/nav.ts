export interface NavItem {
  name: string
  href: string
  testId: string
}

export const TRIP_NAV: NavItem[] = [
  { name: 'Trips', href: '/', testId: 'nav-trips' },
  { name: 'Universal list', href: '/universal', testId: 'nav-universal' },
  { name: 'Recipes', href: '/recipes', testId: 'nav-recipes' },
  { name: 'Simple meals', href: '/simple-meals', testId: 'nav-simple' },
  { name: 'Settings', href: '/settings', testId: 'nav-settings' },
]

export const PLANNER_NAV: NavItem[] = [
  { name: 'Meal plans', href: '/plans', testId: 'nav-planner' },
  { name: 'Meal components', href: '/meal-components', testId: 'nav-components' },
  { name: 'Grocery lists', href: '/grocery', testId: 'nav-grocery' },
  { name: 'Dashboard', href: '/dashboard', testId: 'nav-dashboard' },
]

const isUnder = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`)

/** Whether a nav link stands for the current page. Trips lives at `/` and under `/trips`. */
export function isCurrentPage(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' || isUnder(pathname, '/trips') : isUnder(pathname, href)
}
