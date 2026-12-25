import type { Profile } from '@/types/models'

/**
 * Per-page guided tours for the focused StudentOS surface.
 */

export interface TourStep {
  target?: string | string[]
  title: string
  body: string
}

export interface PageTour {
  id: string
  path: string
  label: string
  steps: TourStep[]
}

const ACTIONS = '[data-tour="page-actions"]'
const NAV = ['[data-tour="nav"]', '[data-tour="mobile-nav"]']
const REPLAY = '[data-tour="replay-tour"]'

export const PAGE_TOURS: PageTour[] = [
  {
    id: 'dashboard',
    path: '/app',
    label: 'Dashboard',
    steps: [
      {
        title: 'Welcome to StudentOS 👋',
        body: 'Everything here is built around four simple pillars: Focus, Habits, Streaks, and your Squad.',
      },
      {
        target: '[data-tour="progress"]',
        title: 'Where you stand',
        body: 'Your level, focus time today, active streak, and unlocked badges — right at the top.',
      },
      {
        target: '[data-tour="focus-cta"]',
        title: 'Jump straight into focus',
        body: 'See when your timer is running or which squadmates are focusing live right now.',
      },
      {
        target: '[data-tour="dashboard-habits"]',
        title: 'Daily habits',
        body: 'Check off habits right from the dashboard to earn XP and keep your streak alive.',
      },
      {
        target: NAV,
        title: 'Simple navigation',
        body: 'Dashboard, Focus, Habits, Squad, Achievements, and Settings — nothing in the way.',
      },
      {
        target: REPLAY,
        title: 'Replay anytime',
        body: 'Tap the compass in the top bar whenever you want a quick tour of the current page.',
      },
    ],
  },

  {
    id: 'focus',
    path: '/app/focus',
    label: 'Focus',
    steps: [
      {
        target: '[data-tour="focus-timer"]',
        title: 'Pomodoro or deep work',
        body: 'Pomodoro runs structured focus and break blocks; Deep Work is open-ended. Only one timer runs at a time so sessions stay accurate.',
      },
      {
        target: '[data-tour="focus-ambient"]',
        title: 'Offline focus sound',
        body: 'Brown or white noise is generated locally in your browser — zero data used.',
      },
      {
        target: '[data-tour="focus-stats"]',
        title: 'Sessions power your streak',
        body: 'Completed focus sessions log automatically, advance your streak, and unlock focus badges.',
      },
    ],
  },

  {
    id: 'habits',
    path: '/app/habits',
    label: 'Habits',
    steps: [
      {
        target: ACTIONS,
        title: 'Start small',
        body: 'Add daily, weekly, or monthly habits — including multi-count targets like 8 glasses of water.',
      },
      {
        target: '[data-tour="habits-week"]',
        title: 'Log every day',
        body: 'Tap a day to toggle or increment. Hitting a habit target earns XP and keeps your streak moving.',
      },
      {
        target: '[data-tour="habits-heatmap"]',
        title: '12-week heatmap',
        body: 'See consistency over time at a glance.',
      },
    ],
  },

  {
    id: 'squad',
    path: '/app/squad',
    label: 'Squad',
    steps: [
      {
        target: ['[data-tour="squad-standings"]', '[data-tour="squad-start"]'],
        title: 'Accountability together',
        body: '3 to 6 people, ranked by weekly XP since Monday. See who is focusing live and send cheers, focus invites, or streak nudges.',
      },
      {
        target: ['[data-tour="squad-invite"]', '[data-tour="squad-start"]'],
        title: 'Share the code',
        body: 'Send your 8-character code to friends. Everyone picks a handle of their own.',
      },
      {
        target: '[data-tour="squad-privacy"]',
        title: 'Privacy-first social',
        body: 'Your squad sees your handle, weekly XP, streak, optional live focus status, and preset nudges — never your name or email.',
      },
    ],
  },

  {
    id: 'achievements',
    path: '/app/achievements',
    label: 'Achievements',
    steps: [
      {
        target: '[data-tour="level-hero"]',
        title: 'XP, levels & freezes',
        body: 'Every Pomodoro, focus block, and habit builds your level and streak. Start with one streak freeze and earn another every 7 days.',
      },
      {
        target: '[data-tour="badges"]',
        title: 'Milestone badges',
        body: 'Track focus hours, streaks, habits, and levels in one place.',
      },
    ],
  },

  {
    id: 'profile',
    path: '/app/profile',
    label: 'Profile',
    steps: [
      {
        target: '[data-tour="profile-hero"]',
        title: 'Your handle-only identity',
        body: 'Customize your banner theme, avatar, live status bubble, and short bio. Real names and emails stay private.',
      },
      {
        target: '[data-tour="profile-kudos"]',
        title: 'One-tap kudos',
        body: 'Friends and squadmates can react to your progress once a day with cheers, fire, hype, or inspiration.',
      },
      {
        target: '[data-tour="profile-heatmap"]',
        title: '12-week consistency',
        body: 'Every focus session and habit check-in lights up your activity grid without sharing private habit names.',
      },
      {
        target: '[data-tour="profile-trophies"]',
        title: 'Pin your favorite trophies',
        body: 'Spotlight up to 3 unlocked badges at the top of your showcase.',
      },
    ],
  },

  {
    id: 'settings',
    path: '/app/settings',
    label: 'Settings',
    steps: [
      {
        target: '[data-tour="settings-tabs"]',
        title: 'Profile, appearance & privacy',
        body: 'Set your timezone, toggle reminders, and opt in or out of sharing your live focus status with your squad.',
      },
      {
        target: REPLAY,
        title: 'Tours live here',
        body: 'Tap the compass anytime to replay a walkthrough.',
      },
    ],
  },
]

export const REPLAY_HINT_TOUR: PageTour = {
  id: 'replay-hint',
  path: '*',
  label: 'Tours',
  steps: [
    {
      target: REPLAY,
      title: 'Every page has a tour now',
      body: 'Tap the compass on any page for a quick walkthrough of what it does.',
    },
  ],
}

export const ALL_TOUR_IDS: readonly string[] = PAGE_TOURS.map((tour) => tour.id)

const TOUR_BY_PATH = new Map(PAGE_TOURS.map((tour) => [tour.path, tour]))

export function tourForPath(pathname: string): PageTour | null {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return TOUR_BY_PATH.get(normalized) ?? null
}

export function withTourDefaults(profile: Profile): Profile {
  const hasTours = Array.isArray(profile.tours_seen)
  const hasHint = typeof profile.tour_replay_hint === 'boolean'
  if (hasTours && hasHint) return profile

  const veteran = Boolean(profile.tour_completed)
  return {
    ...profile,
    tours_seen: hasTours ? profile.tours_seen : veteran ? [...ALL_TOUR_IDS] : [],
    tour_replay_hint: hasHint ? profile.tour_replay_hint : veteran,
  }
}
