import {
  Calendar,
  ChefHat,
  Home,
  Infinity as InfinityIcon,
  ListChecks,
  Puzzle,
  Settings,
  ShoppingCart,
  Utensils,
  type LucideIcon,
} from 'lucide-react'

/** The icon of each page in the navigation, by its `href`. */
export const NAV_ICONS: Record<string, LucideIcon> = {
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
