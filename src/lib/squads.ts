import { addDays, startOfWeek } from 'date-fns'
import { toDateKey } from '@/lib/utils'

/**
 * Squads: the limits and the rules for names, handles, join codes,
 * live co-focus status, and accountability nudges.
 *
 * The database is the authority (migrations 00020 & 00022): every squad write
 * is a function that checks these again. This copy lets a form say what is
 * wrong before the request goes, and runs demo mode. `squads-sql.test.ts` holds
 * the two to the same numbers and the same sentences.
 */

/** Below this a squad is still forming: it works, but asks for more members. */
export const SQUAD_MIN = 3
/** Enforced by a trigger, so it holds for every writer (`SQ001`). */
export const SQUAD_MAX = 6

/** No 0/O, 1/I/L: codes are read aloud and typed from phone screens. */
export const SQUAD_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const SQUAD_CODE_LENGTH = 8

/** Wrong join codes allowed per hour before joining is refused. */
export const JOIN_FAILURES_PER_HOUR = 10

/** Live focus statuses are treated as stale after this window without a heartbeat. */
export const FOCUS_STATUS_STALE_MS = 2 * 60 * 1000

/** Minimum minutes between focus-started notifications sent to squadmates per member. */
export const FOCUS_NOTIFY_COOLDOWN_MINUTES = 15

/** Accountability nudge types (template-only, no free text, zero XP). */
export type SquadNudgeKind = 'cheer' | 'focus_invite' | 'streak_nudge'

export const NUDGE_TARGET_COOLDOWN_HOURS = 4
export const NUDGE_DAILY_CAP = 6
export const INVITE_DAILY_CAP = 10
export const FRIEND_REQUEST_DAILY_CAP = 20

export const SQUAD_NUDGE_META: Record<
  SquadNudgeKind,
  { label: string; emoji: string; title: (sender: string) => string; body: string }
> = {
  cheer: {
    label: 'Send a cheer',
    emoji: '🎉',
    title: (sender) => `${sender} cheered you on`,
    body: 'Keep showing up — your squad sees the work.',
  },
  focus_invite: {
    label: 'Invite to focus',
    emoji: '⏱️',
    title: (sender) => `${sender} invited you to focus`,
    body: 'Jump into a Pomodoro or deep work session together.',
  },
  streak_nudge: {
    label: 'Streak nudge',
    emoji: '🔥',
    title: (sender) => `${sender} sent a streak nudge`,
    body: "Log a quick habit or focus block to keep today's streak alive.",
  },
}

export const SQUAD_NAME_LENGTH = { min: 2, max: 40 } as const
export const HANDLE_PATTERN = /^[A-Za-z0-9_]{3,20}$/

/** The sentences the database uses, word for word. */
export const SQUAD_MESSAGES = {
  name: 'A squad name is 2 to 40 characters.',
  handle: 'A handle is 3 to 20 letters, numbers or underscores.',
  alreadyInToStart: "You're already in a squad. Leave it before starting another.",
  alreadyInToJoin: "You're already in a squad. Leave it before joining another.",
  wrongCode: 'No squad has that code. Check it with whoever sent it.',
  tooManyWrong: 'Too many wrong codes. Try again in an hour.',
  full: `That squad is full (${SQUAD_MAX} of ${SQUAD_MAX}).`,
  notInSquad: "You're not in a squad.",
  ownerOnly: "Only the squad's owner can do that.",
  noSuchHandle: 'Nobody in your squad goes by that handle.',
  removeSelf: 'To go yourself, leave the squad.',
  handleTaken: (handle: string) => `Someone in that squad already goes by "${handle}". Pick another handle.`,
  nudgeSelf: "You can't nudge yourself.",
  nudgeCooldown: 'You already nudged them recently. Try again in a few hours.',
  nudgeDailyCap: "You've sent all your nudges for today. Save the rest for tomorrow.",
  invalidNudge: 'Pick a valid nudge.',
  handleAlreadyTaken: 'That handle is already taken. Try another one.',
  noUserWithHandle: 'No student has that handle. Double-check it and try again.',
  inviteSelf: "You can't invite yourself.",
  inviteAlreadyInSquad: "They're already in a squad.",
  inviteAlreadyPending: (handle: string) => `An invite to @${handle} is already waiting.`,
  inviteDailyCap: "You've sent too many invites today. Try again tomorrow.",
  inviteNotFound: 'That invitation is no longer available.',
} as const

export const FRIEND_MESSAGES = {
  claimHandleFirst: 'Claim a @handle on your profile before adding friends.',
  addSelf: "You can't add yourself as a friend.",
  alreadyFriends: (handle: string) => `You're already friends with @${handle}.`,
  alreadyPending: (handle: string) => `A friend request to @${handle} is already pending.`,
  dailyCap: "You've sent too many friend requests today. Try again tomorrow.",
  requestNotFound: 'That friend request is no longer available.',
  friendNotFound: 'That friend is no longer in your list.',
} as const

export interface StudyWeek {
  /** Monday 00:00, local. */
  start: Date
  /** Next Monday 00:00 — exclusive. */
  end: Date
  /** yyyy-MM-dd of the Monday. */
  key: string
}

/** The Monday–Sunday week window used for squad XP standings. */
export function studyWeek(now: Date = new Date()): StudyWeek {
  const start = startOfWeek(now, { weekStartsOn: 1 })
  return {
    start,
    end: addDays(start, 7),
    key: toDateKey(start),
  }
}

/** A code as typed — any case, with dashes or spaces — as the database reads it. */
export function normalizeCode(input: string): string {
  return input.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
}

/** "ABCD-EFGH": easier to read out than eight characters in a row. */
export function formatCode(code: string): string {
  return code.length === SQUAD_CODE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code
}

/** Trimmed, with runs of spaces collapsed, as squad_check_name() stores it. */
export function tidyName(input: string): string {
  return input.trim().replace(/\s+/g, ' ')
}

/** What is wrong with a squad name, or null. */
export function nameProblem(input: string): string | null {
  const name = tidyName(input)
  return name.length < SQUAD_NAME_LENGTH.min || name.length > SQUAD_NAME_LENGTH.max ? SQUAD_MESSAGES.name : null
}

/** What is wrong with a handle, or null. */
export function handleProblem(input: string): string | null {
  return HANDLE_PATTERN.test(input.trim()) ? null : SQUAD_MESSAGES.handle
}

export interface Ranked<Row> {
  row: Row
  /** 1-based; equal XP shares a rank, and the next rank skips (1, 1, 3). */
  rank: number
}

/** Standings by weekly XP, highest first, ties sharing a place. */
export function rankStandings<Row extends { weeklyXp: number; handle: string }>(rows: Row[]): Ranked<Row>[] {
  const sorted = [...rows].sort(
    (a, b) => b.weeklyXp - a.weeklyXp || a.handle.toLowerCase().localeCompare(b.handle.toLowerCase()),
  )
  return sorted.map((row) => ({ row, rank: sorted.findIndex((other) => other.weeklyXp === row.weeklyXp) + 1 }))
}

/** "1st", "2nd", "3rd", "4th"… for "You're 2nd of 5 this week". */
export function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

/** A fresh join code, for demo mode: uniform over the alphabet (rejection sampling). */
export function randomCode(
  random: (count: number) => ArrayLike<number> = (count) => crypto.getRandomValues(new Uint8Array(count)),
): string {
  const limit = 256 - (256 % SQUAD_CODE_ALPHABET.length)
  let code = ''
  while (code.length < SQUAD_CODE_LENGTH) {
    for (const byte of Array.from(random(16))) {
      if (byte >= limit) continue
      code += SQUAD_CODE_ALPHABET[byte % SQUAD_CODE_ALPHABET.length]
      if (code.length === SQUAD_CODE_LENGTH) break
    }
  }
  return code
}
