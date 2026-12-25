/**
 * The changelog StudentOS shows after an update.
 * Entries must be listed newest first, unique dates, and never future-dated
 * relative to release so brand-new accounts aren't flooded on signup.
 */

export type ReleaseChangeKind = 'new' | 'improved' | 'fixed'

export interface ReleaseChange {
  kind: ReleaseChangeKind
  title: string
  body: string
}

export interface Release {
  date: string
  title: string
  changes: ReleaseChange[]
}

export const RELEASES: Release[] = [
  {
    date: '2026-12-23',
    title: 'Focused, free & live with your squad',
    changes: [
      {
        kind: 'new',
        title: 'Live co-focus & squad nudges',
        body: 'See when your squadmates are in a Pomodoro or Deep Work session right now, and send quick cheers, focus invites, or streak nudges.',
      },
      {
        kind: 'improved',
        title: 'Habits keep your streak alive',
        body: 'Multi-count habits now track progress step by step, and completing any habit advances your daily streak alongside focus sessions.',
      },
      {
        kind: 'improved',
        title: '100% free, no clutter, no ads',
        body: 'StudentOS now focuses cleanly on Timers, Habits, Streaks, and Squads — faster, lighter, and completely free.',
      },
    ],
  },
  {
    date: '2026-10-08',
    title: 'Squads',
    changes: [
      {
        kind: 'new',
        title: 'Study with a squad',
        body: 'Start a private squad of three to six using an 8-character code and track weekly XP and streaks together by handle.',
      },
    ],
  },
  {
    date: '2026-09-20',
    title: 'Streak freezes from day one',
    changes: [
      {
        kind: 'fixed',
        title: 'Protected from day one',
        body: 'You start with one streak freeze and earn another for every 7-day streak (up to 2).',
      },
    ],
  },
]

export const LATEST_RELEASE_DATE: string = RELEASES[0]?.date ?? ''

export function unseenReleases(marker: string | null, accountCreatedOn: string): Release[] {
  const since = marker && marker.length > 0 ? marker : accountCreatedOn
  return RELEASES.filter((release) => release.date > since)
}
