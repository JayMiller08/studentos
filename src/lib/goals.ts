/**
 * User goals offered during onboarding and editable later in Settings.
 * Shared in one place so the two pickers never drift out of sync.
 */
export const GOAL_OPTIONS = [
  { id: 'focus', emoji: '🧠', label: 'Build deep focus habits' },
  { id: 'productivity', emoji: '⏱️', label: 'Stay consistent every day' },
  { id: 'balance', emoji: '🧘', label: 'Keep healthy routines' },
  { id: 'accountability', emoji: '🤝', label: 'Stay accountable with a squad' },
  { id: 'grades', emoji: '🎯', label: 'Hit my study goals' },
] as const

export const MAX_GOALS = 3
