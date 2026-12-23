import {
  LayoutDashboard,
  type LucideIcon,
  Repeat,
  Settings,
  Timer,
  Trophy,
  UserRound,
  Users,
} from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Exact-match highlighting (for the index route). */
  end?: boolean
}

export interface NavSection {
  label: string | null
  items: NavItem[]
}

/**
 * Single source of truth for app navigation. Both the desktop sidebar and the
 * mobile bottom bar derive from this file.
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    label: null,
    items: [{ to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true }],
  },
  {
    label: 'Core',
    items: [
      { to: '/app/focus', label: 'Focus', icon: Timer },
      { to: '/app/habits', label: 'Habits', icon: Repeat },
      { to: '/app/squad', label: 'Squad', icon: Users },
      { to: '/app/achievements', label: 'Achievements', icon: Trophy },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/app/profile', label: 'Profile', icon: UserRound },
      { to: '/app/settings', label: 'Settings', icon: Settings },
    ],
  },
]

/** Items pinned to the mobile bottom navigation (5 thumb-reachable slots). */
export const MOBILE_NAV_ITEMS: NavItem[] = [
  { to: '/app', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/app/focus', label: 'Focus', icon: Timer },
  { to: '/app/habits', label: 'Habits', icon: Repeat },
  { to: '/app/squad', label: 'Squad', icon: Users },
  { to: '/app/settings', label: 'Settings', icon: Settings },
]
