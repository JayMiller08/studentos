/**
 * Central query-key registry. Every TanStack Query key in the app is built
 * here so invalidation is consistent and typo-proof.
 */
export const queryKeys = {
  studySessions: (userId: string) => ['study-sessions', userId] as const,
  pomodoroSessions: (userId: string) => ['pomodoro-sessions', userId] as const,
  habits: (userId: string) => ['habits', userId] as const,
  habitLogs: (userId: string, from: string, to: string) =>
    ['habit-logs', userId, from, to] as const,
  allHabitLogs: (userId: string) => ['habit-logs', userId] as const,
  notifications: (userId: string) => ['notifications', userId] as const,
  achievements: (userId: string) => ['achievements', userId] as const,
  badges: () => ['badges'] as const,
  // Invalidating ['squad', userId] refreshes the squad, standings, activity, and invitations together.
  squad: (userId: string) => ['squad', userId] as const,
  mySquad: (userId: string) => ['squad', userId, 'mine'] as const,
  squadBoard: (userId: string) => ['squad', userId, 'board'] as const,
  squadQuests: (userId: string) => ['squad', userId, 'quests'] as const,
  squadActivity: (userId: string) => ['squad', userId, 'activity'] as const,
  squadInvitations: (userId: string) => ['squad', userId, 'invitations'] as const,
  friends: (userId: string) => ['friends', userId] as const,
  friendStatus: (userId: string, handle: string) =>
    ['friends', userId, 'status', handle.trim().toLowerCase()] as const,
  publicProfile: (handle: string) => ['public-profile', handle.trim().toLowerCase()] as const,
  squadInvitePreview: (code: string, by?: string | null) =>
    ['squad-invite-preview', code.trim().toUpperCase(), (by ?? '').trim().toLowerCase()] as const,
} as const
