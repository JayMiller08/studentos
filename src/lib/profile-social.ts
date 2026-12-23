import { eachDayOfInterval, subDays } from 'date-fns'
import { toDateKey } from '@/lib/utils'
import {
  DEFAULT_PROFILE_VISIBILITY,
  type BannerThemeId,
  type ProfileKudosKind,
  type ProfileVisibility,
} from '@/types/models'

/**
 * Shared constants, visual presets, and validation helpers for StudentOS
 * social profiles. Mirrored by migration 00024_social_profiles.sql and verified
 * by profile-social-sql.test.ts.
 */

export const PROFILE_LIMITS = {
  bioMax: 160,
  statusMax: 60,
  statusEmojiMax: 8,
  pinnedBadgesMax: 3,
} as const

export const KUDOS_TARGET_COOLDOWN_HOURS = 24
export const KUDOS_DAILY_CAP = 20

export const PROFILE_KUDOS_ORDER: readonly ProfileKudosKind[] = ['fire', 'clap', 'bolt', 'target']

export const PROFILE_KUDOS_META: Record<
  ProfileKudosKind,
  { label: string; shortLabel: string; emoji: string }
> = {
  fire: { label: 'Send fire', shortLabel: 'Fire', emoji: '🔥' },
  clap: { label: 'Send kudos', shortLabel: 'Kudos', emoji: '👏' },
  bolt: { label: 'Keep going', shortLabel: 'Hype', emoji: '⚡' },
  target: { label: 'Inspired me', shortLabel: 'Inspired', emoji: '🎯' },
}

export const PROFILE_KUDOS_MESSAGES = {
  selfKudos: "You can't send kudos to yourself.",
  cooldown: 'You already sent kudos to them today. Come back tomorrow!',
  dailyCap: "You've sent all your kudos for today. Save the rest for tomorrow.",
  invalidKind: 'Pick a valid kudos reaction.',
} as const

export interface BannerThemeDef {
  id: BannerThemeId
  name: string
  description: string
  cssBackground: string
  swatch: string
  qrColors: [string, string, string]
}

export const BANNER_THEMES: readonly BannerThemeDef[] = [
  {
    id: 'aurora',
    name: 'Aurora',
    description: 'Indigo & sky light wash',
    cssBackground:
      'radial-gradient(circle at 18% 20%, oklch(0.68 0.2 260 / 0.85), transparent 58%), radial-gradient(circle at 82% 10%, oklch(0.66 0.22 300 / 0.72), transparent 52%), linear-gradient(135deg, oklch(0.32 0.14 264), oklch(0.45 0.2 266))',
    swatch: 'linear-gradient(135deg, oklch(0.42 0.18 264), oklch(0.62 0.22 296))',
    qrColors: ['#0f172a', '#1e293b', '#1d4ed8'],
  },
  {
    id: 'midnight',
    name: 'Midnight',
    description: 'Deep library twilight',
    cssBackground:
      'radial-gradient(circle at 25% 15%, oklch(0.48 0.18 272 / 0.65), transparent 55%), radial-gradient(circle at 85% 90%, oklch(0.42 0.14 235 / 0.6), transparent 52%), linear-gradient(135deg, oklch(0.2 0.05 266), oklch(0.28 0.09 272))',
    swatch: 'linear-gradient(135deg, oklch(0.22 0.06 266), oklch(0.38 0.14 275))',
    qrColors: ['#090d1a', '#171a33', '#312e81'],
  },
  {
    id: 'ember',
    name: 'Ember',
    description: 'Warm streak firelight',
    cssBackground:
      'radial-gradient(circle at 20% 80%, oklch(0.66 0.2 35 / 0.88), transparent 58%), radial-gradient(circle at 82% 20%, oklch(0.72 0.17 65 / 0.7), transparent 50%), linear-gradient(135deg, oklch(0.36 0.14 24), oklch(0.5 0.19 36))',
    swatch: 'linear-gradient(135deg, oklch(0.44 0.18 25), oklch(0.7 0.17 58))',
    qrColors: ['#2a120a', '#7c2d12', '#c2410c'],
  },
  {
    id: 'mint',
    name: 'Mint',
    description: 'Calm botanical focus',
    cssBackground:
      'radial-gradient(circle at 15% 25%, oklch(0.7 0.16 172 / 0.8), transparent 56%), radial-gradient(circle at 85% 75%, oklch(0.64 0.16 150 / 0.72), transparent 55%), linear-gradient(135deg, oklch(0.28 0.08 178), oklch(0.44 0.13 158))',
    swatch: 'linear-gradient(135deg, oklch(0.34 0.1 174), oklch(0.64 0.16 155))',
    qrColors: ['#042f2e', '#065f46', '#0d9488'],
  },
  {
    id: 'solar',
    name: 'Solar',
    description: 'Golden hour energy',
    cssBackground:
      'radial-gradient(circle at 22% 22%, oklch(0.8 0.16 82 / 0.82), transparent 54%), radial-gradient(circle at 84% 72%, oklch(0.68 0.19 48 / 0.78), transparent 55%), linear-gradient(135deg, oklch(0.42 0.12 68), oklch(0.56 0.17 52))',
    swatch: 'linear-gradient(135deg, oklch(0.58 0.16 55), oklch(0.8 0.15 84))',
    qrColors: ['#2c1c05', '#78350f', '#b45309'],
  },
  {
    id: 'cosmic',
    name: 'Cosmic',
    description: 'Violet nebula glow',
    cssBackground:
      'radial-gradient(circle at 18% 30%, oklch(0.62 0.24 304 / 0.85), transparent 54%), radial-gradient(circle at 86% 24%, oklch(0.64 0.21 340 / 0.65), transparent 52%), linear-gradient(135deg, oklch(0.26 0.12 292), oklch(0.42 0.2 312))',
    swatch: 'linear-gradient(135deg, oklch(0.34 0.18 294), oklch(0.62 0.22 332))',
    qrColors: ['#1e1033', '#4c1d95', '#a21caf'],
  },
  {
    id: 'ocean',
    name: 'Ocean',
    description: 'Clear deep-work teal',
    cssBackground:
      'radial-gradient(circle at 16% 76%, oklch(0.68 0.14 208 / 0.85), transparent 58%), radial-gradient(circle at 84% 20%, oklch(0.62 0.18 238 / 0.72), transparent 55%), linear-gradient(135deg, oklch(0.28 0.09 224), oklch(0.44 0.14 214))',
    swatch: 'linear-gradient(135deg, oklch(0.34 0.12 230), oklch(0.64 0.15 202))',
    qrColors: ['#082f49', '#0e7490', '#0284c7'],
  },
  {
    id: 'ink',
    name: 'Ink',
    description: 'Minimalist graphite',
    cssBackground:
      'radial-gradient(circle at 80% 15%, oklch(0.5 0.05 262 / 0.55), transparent 55%), linear-gradient(135deg, oklch(0.22 0.02 262), oklch(0.34 0.03 262))',
    swatch: 'linear-gradient(135deg, oklch(0.22 0.02 262), oklch(0.42 0.04 262))',
    qrColors: ['#111827', '#1f2937', '#374151'],
  },
]

const BANNER_THEME_MAP = new Map<BannerThemeId, BannerThemeDef>(
  BANNER_THEMES.map((theme) => [theme.id, theme]),
)

export function normalizeBannerTheme(value: string | null | undefined): BannerThemeId {
  if (value && BANNER_THEME_MAP.has(value as BannerThemeId)) {
    return value as BannerThemeId
  }
  return 'aurora'
}

export function getBannerTheme(id: string | null | undefined): BannerThemeDef {
  return BANNER_THEME_MAP.get(normalizeBannerTheme(id)) ?? BANNER_THEMES[0]!
}

export type AvatarToneId = 'aurora' | 'ember' | 'mint' | 'cosmic' | 'ocean' | 'solar' | 'ink'

export interface AvatarToneDef {
  id: AvatarToneId
  label: string
  bgStyle: string
}

export const AVATAR_TONES: readonly AvatarToneDef[] = [
  { id: 'aurora', label: 'Aurora', bgStyle: 'linear-gradient(135deg, oklch(0.45 0.19 264), oklch(0.62 0.2 292))' },
  { id: 'ember', label: 'Ember', bgStyle: 'linear-gradient(135deg, oklch(0.5 0.2 24), oklch(0.68 0.19 46))' },
  { id: 'mint', label: 'Mint', bgStyle: 'linear-gradient(135deg, oklch(0.46 0.14 166), oklch(0.64 0.15 148))' },
  { id: 'cosmic', label: 'Cosmic', bgStyle: 'linear-gradient(135deg, oklch(0.44 0.2 296), oklch(0.6 0.21 334))' },
  { id: 'ocean', label: 'Ocean', bgStyle: 'linear-gradient(135deg, oklch(0.46 0.14 224), oklch(0.64 0.15 202))' },
  { id: 'solar', label: 'Solar', bgStyle: 'linear-gradient(135deg, oklch(0.56 0.16 56), oklch(0.74 0.15 80))' },
  { id: 'ink', label: 'Ink', bgStyle: 'linear-gradient(135deg, oklch(0.24 0.03 262), oklch(0.42 0.04 262))' },
]

const AVATAR_TONE_MAP = new Map<AvatarToneId, AvatarToneDef>(
  AVATAR_TONES.map((tone) => [tone.id, tone]),
)

export interface AvatarIconDef {
  id: string
  label: string
  defaultTone: AvatarToneId
}

export const AVATAR_ICONS: readonly AvatarIconDef[] = [
  { id: 'grad', label: 'Graduate', defaultTone: 'aurora' },
  { id: 'brain', label: 'Deep thinker', defaultTone: 'cosmic' },
  { id: 'book', label: 'Scholar', defaultTone: 'ocean' },
  { id: 'code', label: 'Coder', defaultTone: 'aurora' },
  { id: 'terminal', label: 'Terminal', defaultTone: 'ink' },
  { id: 'atom', label: 'Scientist', defaultTone: 'ocean' },
  { id: 'rocket', label: 'Rocket', defaultTone: 'ocean' },
  { id: 'flame', label: 'Streak keeper', defaultTone: 'ember' },
  { id: 'bolt', label: 'High voltage', defaultTone: 'solar' },
  { id: 'target', label: 'Focused', defaultTone: 'ember' },
  { id: 'coffee', label: 'Coffee fuel', defaultTone: 'solar' },
  { id: 'headset', label: 'Lo-fi focus', defaultTone: 'mint' },
  { id: 'music', label: 'Music', defaultTone: 'cosmic' },
  { id: 'palette', label: 'Creator', defaultTone: 'cosmic' },
  { id: 'gamepad', label: 'Gamer', defaultTone: 'aurora' },
  { id: 'trophy', label: 'Champion', defaultTone: 'solar' },
  { id: 'crown', label: 'Leader', defaultTone: 'solar' },
  { id: 'sparkles', label: 'Spark', defaultTone: 'aurora' },
  { id: 'moon', label: 'Night owl', defaultTone: 'aurora' },
  { id: 'sun', label: 'Early bird', defaultTone: 'solar' },
  { id: 'sprout', label: 'Habit grower', defaultTone: 'mint' },
  { id: 'mountain', label: 'Climber', defaultTone: 'mint' },
  { id: 'cat', label: 'Cat', defaultTone: 'ember' },
  { id: 'gem', label: 'Gem', defaultTone: 'ocean' },
]

const AVATAR_ICON_MAP = new Map<string, AvatarIconDef>(
  AVATAR_ICONS.map((icon) => [icon.id, icon]),
)

const LEGACY_ICON_ALIASES: Record<string, string> = {
  owl: 'moon',
  books: 'book',
  laptop: 'code',
  star: 'sparkles',
  planet: 'atom',
  bird: 'sun',
}

export interface ParsedAvatarPreset {
  iconId: string
  toneId: AvatarToneId
  label: string
  bgStyle: string
}

export function formatAvatarPreset(iconId: string, toneId: AvatarToneId): string {
  const safeIcon = LEGACY_ICON_ALIASES[iconId] ?? (AVATAR_ICON_MAP.has(iconId) ? iconId : 'moon')
  const safeTone = AVATAR_TONE_MAP.has(toneId) ? toneId : 'aurora'
  return `${safeIcon}--${safeTone}`
}

export function parseAvatarPreset(raw: string | null | undefined): ParsedAvatarPreset | null {
  if (!raw) return null
  const [rawIcon = '', rawTone = ''] = raw.trim().toLowerCase().split('--')
  const iconId = LEGACY_ICON_ALIASES[rawIcon] ?? rawIcon
  const icon = AVATAR_ICON_MAP.get(iconId)
  if (!icon) return null
  const toneId = AVATAR_TONE_MAP.has(rawTone as AvatarToneId)
    ? (rawTone as AvatarToneId)
    : icon.defaultTone
  const tone = AVATAR_TONE_MAP.get(toneId) ?? AVATAR_TONES[0]!
  return {
    iconId: icon.id,
    toneId: tone.id,
    label: icon.label,
    bgStyle: tone.bgStyle,
  }
}

export function getAvatarTone(toneId: AvatarToneId | null | undefined): AvatarToneDef {
  return (toneId && AVATAR_TONE_MAP.get(toneId)) || AVATAR_TONES[0]!
}

export const STATUS_QUICK_PICKS: ReadonlyArray<{ emoji: string; text: string }> = [
  { emoji: '🎧', text: 'Deep in focus' },
  { emoji: '📚', text: 'Exam prep mode' },
  { emoji: '☕', text: 'Morning study' },
  { emoji: '🧠', text: 'Learning something new' },
  { emoji: '🔥', text: 'Protecting the streak' },
  { emoji: '🌙', text: 'Late night grind' },
]

export function normalizeVisibility(
  value: Partial<ProfileVisibility> | null | undefined,
): ProfileVisibility {
  return {
    show_heatmap: value?.show_heatmap ?? DEFAULT_PROFILE_VISIBILITY.show_heatmap,
    show_badges: value?.show_badges ?? DEFAULT_PROFILE_VISIBILITY.show_badges,
    show_focus_hours: value?.show_focus_hours ?? DEFAULT_PROFILE_VISIBILITY.show_focus_hours,
    show_activity: value?.show_activity ?? DEFAULT_PROFILE_VISIBILITY.show_activity,
  }
}

export function bioProblem(bio: string): string | null {
  if (bio.trim().length > PROFILE_LIMITS.bioMax) {
    return `Bio must be ${PROFILE_LIMITS.bioMax} characters or fewer.`
  }
  return null
}

export function statusProblem(statusText: string): string | null {
  if (statusText.trim().length > PROFILE_LIMITS.statusMax) {
    return `Status must be ${PROFILE_LIMITS.statusMax} characters or fewer.`
  }
  return null
}

export function streakTier(days: number): { label: string; tone: 'streak' | 'xp' } | null {
  if (days >= 30) return { label: 'Streak Society', tone: 'xp' }
  if (days >= 7) return { label: '7-Day Flame', tone: 'streak' }
  return null
}

export function formatFocusHours(minutes: number): string {
  if (minutes <= 0) return '0m'
  if (minutes < 60) return `${Math.round(minutes)}m`
  const hours = minutes / 60
  return hours >= 10 ? `${Math.round(hours)}h` : `${hours.toFixed(1).replace(/\.0$/, '')}h`
}

export interface HeatmapPoint {
  date: string
  level: 0 | 1 | 2 | 3 | 4
}

export function activityLevel(minutes: number, habitsDone: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes <= 0 && habitsDone <= 0) return 0
  if (minutes >= 90 || (minutes >= 50 && habitsDone >= 2) || habitsDone >= 5) return 4
  if (minutes >= 50 || habitsDone >= 3) return 3
  if (minutes >= 20 || habitsDone >= 2) return 2
  return 1
}

/**
 * Expands sparse active-day entries into a contiguous array ending today
 * (default 84 days = 12 weeks) so the heatmap always aligns cleanly by week.
 */
export function buildHeatmapDays(
  entries: ReadonlyArray<{ date: string; level: number }>,
  days = 84,
  now: Date = new Date(),
): HeatmapPoint[] {
  const byDate = new Map<string, 0 | 1 | 2 | 3 | 4>()
  for (const entry of entries) {
    const clamped = Math.max(0, Math.min(4, Math.round(entry.level))) as 0 | 1 | 2 | 3 | 4
    byDate.set(entry.date, clamped)
  }
  return eachDayOfInterval({ start: subDays(now, days - 1), end: now }).map((day) => {
    const key = toDateKey(day)
    return { date: key, level: byDate.get(key) ?? 0 }
  })
}
