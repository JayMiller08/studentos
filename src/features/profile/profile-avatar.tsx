import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { getAvatarIconComponent } from '@/features/profile/avatar-icons'
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion'
import { parseAvatarPreset } from '@/lib/profile-social'
import { cn, getInitials } from '@/lib/utils'

export interface ProfileAvatarProps {
  handle: string
  /** Accepted for caller compatibility; custom user photos are not rendered. */
  avatarUrl?: string | null
  avatarPreset?: string | null
  size?: 'sm' | 'md' | 'lg' | 'xl'
  isFocusing?: boolean
  streak?: number
  className?: string
}

const SIZE_CLASSES: Record<
  NonNullable<ProfileAvatarProps['size']>,
  { box: string; icon: string; text: string; dot: string }
> = {
  sm: { box: 'size-9', icon: 'size-4.5', text: 'text-xs', dot: 'size-2.5 border' },
  md: { box: 'size-11', icon: 'size-5.5', text: 'text-sm', dot: 'size-3 border-2' },
  lg: { box: 'size-16', icon: 'size-8', text: 'text-xl', dot: 'size-3.5 border-2' },
  xl: { box: 'size-24 sm:size-28', icon: 'size-11 sm:size-13', text: 'text-3xl sm:text-4xl', dot: 'size-4.5 border-[3px]' },
}

/**
 * Icon-only student avatar: renders a curated vector icon on a selectable
 * gradient backdrop (or handle initials when unset), with a Discord-style
 * live focus presence ring and subtle streak-tier aura.
 */
export function ProfileAvatar({
  handle,
  avatarPreset,
  size = 'md',
  isFocusing = false,
  streak = 0,
  className,
}: ProfileAvatarProps) {
  const reducedMotion = usePrefersReducedMotion()
  const parsed = parseAvatarPreset(avatarPreset)
  const Icon = parsed ? getAvatarIconComponent(parsed.iconId) : null
  const metrics = SIZE_CLASSES[size]
  const fallbackText = handle ? getInitials(handle.replace(/_/g, ' ')) : 'SO'

  const ringClass = isFocusing
    ? 'ring-[3px] ring-success ring-offset-2 ring-offset-card'
    : streak >= 30
      ? 'ring-[3px] ring-xp/80 ring-offset-2 ring-offset-card'
      : streak >= 7
        ? 'ring-2 ring-streak/65 ring-offset-2 ring-offset-card'
        : 'ring-2 ring-card'

  return (
    <div className={cn('relative inline-flex shrink-0', className)}>
      <Avatar className={cn(metrics.box, ringClass, 'shadow-e2')}>
        <AvatarFallback
          className={cn(
            parsed && Icon
              ? 'text-primary-foreground select-none'
              : 'bg-primary/15 text-primary font-display font-bold',
            !(parsed && Icon) && metrics.text,
          )}
          style={parsed && Icon ? { background: parsed.bgStyle } : undefined}
        >
          {parsed && Icon ? (
            <Icon aria-hidden className={cn(metrics.icon, 'text-white')} strokeWidth={2} />
          ) : (
            fallbackText
          )}
        </AvatarFallback>
      </Avatar>

      {isFocusing ? (
        <span
          role="img"
          aria-label="Focusing live"
          className={cn(
            'bg-success border-card absolute right-0.5 bottom-0.5 rounded-full shadow-sm',
            metrics.dot,
            !reducedMotion && 'animate-pulse',
          )}
        />
      ) : null}
    </div>
  )
}
