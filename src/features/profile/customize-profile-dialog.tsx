import { Check, Loader2, Pin, X } from 'lucide-react'
import * as React from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { getAvatarIconComponent } from '@/features/profile/avatar-icons'
import { useUpdateSocialProfile } from '@/features/profile/hooks'
import { ProfileAvatar } from '@/features/profile/profile-avatar'
import {
  AVATAR_ICONS,
  AVATAR_TONES,
  BANNER_THEMES,
  bioProblem,
  formatAvatarPreset,
  getAvatarTone,
  getBannerTheme,
  normalizeBannerTheme,
  normalizeVisibility,
  parseAvatarPreset,
  PROFILE_LIMITS,
  STATUS_QUICK_PICKS,
  statusProblem,
  type AvatarToneId,
} from '@/lib/profile-social'
import { cn } from '@/lib/utils'
import { BADGES } from '@/services/gamification-service'
import type { BannerThemeId, Profile, ProfileVisibility } from '@/types/models'

const BADGE_BY_ID = new Map(BADGES.map((b) => [b.id, b]))

const VISIBILITY_OPTIONS: Array<{
  key: keyof ProfileVisibility
  label: string
  description: string
}> = [
  {
    key: 'show_heatmap',
    label: '12-week consistency heatmap',
    description: 'Show daily activity intensity (never habit names or notes)',
  },
  {
    key: 'show_badges',
    label: 'Trophy showcase & pinned badges',
    description: 'Display unlocked milestone badges on your public profile',
  },
  {
    key: 'show_focus_hours',
    label: 'Focus hours',
    description: 'Display your weekly and all-time focused time',
  },
  {
    key: 'show_activity',
    label: 'Recent milestones feed',
    description: 'Show recent badge unlocks and kudos received',
  },
]

export interface CustomizeProfileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  profile: Profile
  unlockedBadgeIds: string[]
  defaultTab?: 'identity' | 'status' | 'showcase'
}

export function CustomizeProfileDialog({
  open,
  onOpenChange,
  profile,
  unlockedBadgeIds,
  defaultTab = 'identity',
}: CustomizeProfileDialogProps) {
  const updateProfile = useUpdateSocialProfile()
  const initialAvatar = parseAvatarPreset(profile.avatar_preset)

  const [bannerTheme, setBannerTheme] = React.useState<BannerThemeId>(
    normalizeBannerTheme(profile.banner_theme),
  )
  const [selectedIcon, setSelectedIcon] = React.useState<string | null>(initialAvatar?.iconId ?? null)
  const [selectedTone, setSelectedTone] = React.useState<AvatarToneId>(initialAvatar?.toneId ?? 'aurora')
  const [bio, setBio] = React.useState(profile.bio ?? '')
  const [statusEmoji, setStatusEmoji] = React.useState(profile.status_emoji ?? '')
  const [statusText, setStatusText] = React.useState(profile.status_text ?? '')
  const [pinnedBadges, setPinnedBadges] = React.useState<string[]>(profile.pinned_badges ?? [])
  const [visibility, setVisibility] = React.useState<ProfileVisibility>(
    normalizeVisibility(profile.profile_visibility),
  )
  const [formError, setFormError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open) return
    const parsed = parseAvatarPreset(profile.avatar_preset)
    setBannerTheme(normalizeBannerTheme(profile.banner_theme))
    setSelectedIcon(parsed?.iconId ?? null)
    setSelectedTone(parsed?.toneId ?? 'aurora')
    setBio(profile.bio ?? '')
    setStatusEmoji(profile.status_emoji ?? '')
    setStatusText(profile.status_text ?? '')
    setPinnedBadges((profile.pinned_badges ?? []).slice(0, PROFILE_LIMITS.pinnedBadgesMax))
    setVisibility(normalizeVisibility(profile.profile_visibility))
    setFormError(null)
  }, [open, profile])

  const previewBanner = getBannerTheme(bannerTheme)
  const activeTone = getAvatarTone(selectedTone)
  const previewAvatarPreset = selectedIcon ? formatAvatarPreset(selectedIcon, selectedTone) : null
  const validUnlocked = unlockedBadgeIds.filter((id) => BADGE_BY_ID.has(id))

  function togglePinned(badgeId: string) {
    setPinnedBadges((current) => {
      if (current.includes(badgeId)) return current.filter((id) => id !== badgeId)
      if (current.length >= PROFILE_LIMITS.pinnedBadgesMax) return current
      return [...current, badgeId]
    })
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault()
    const error = bioProblem(bio) ?? statusProblem(statusText)
    if (error) {
      setFormError(error)
      return
    }
    setFormError(null)

    const patch: Partial<Profile> = {
      banner_theme: bannerTheme,
      avatar_preset: previewAvatarPreset,
      avatar_url: null,
      bio: bio.trim() || null,
      status_emoji: statusEmoji.trim() || null,
      status_text: statusText.trim() || null,
      pinned_badges: pinnedBadges.slice(0, PROFILE_LIMITS.pinnedBadgesMax),
      profile_visibility: visibility,
    }

    updateProfile.mutate(patch, {
      onSuccess: () => onOpenChange(false),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 px-6 pt-6 pb-2">
          <DialogTitle>Customize profile</DialogTitle>
          <DialogDescription>
            Pick a profile icon, color, banner theme, and status for your handle-only profile.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-2">
            {/* Live mini preview */}
            <div className="bg-muted/30 overflow-hidden rounded-xl border">
              <div className="h-14 w-full" style={{ background: previewBanner.cssBackground }} />
              <div className="flex items-center gap-3 px-4 pb-3">
                <ProfileAvatar
                  handle={profile.handle ?? 'you'}
                  avatarPreset={previewAvatarPreset}
                  size="lg"
                  streak={profile.current_streak}
                  className="-mt-7"
                />
                <div className="min-w-0 pt-1">
                  <p className="font-display truncate text-sm font-bold">
                    @{profile.handle ?? 'your_handle'}
                  </p>
                  {statusText || statusEmoji ? (
                    <p className="text-muted-foreground truncate text-xs">
                      {statusEmoji ? `${statusEmoji} ` : ''}
                      {statusText}
                    </p>
                  ) : (
                    <p className="text-muted-foreground truncate text-xs">{previewBanner.name} theme</p>
                  )}
                </div>
              </div>
            </div>

            <Tabs defaultValue={defaultTab} className="space-y-4">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="identity">Identity</TabsTrigger>
                <TabsTrigger value="status">Status &amp; Bio</TabsTrigger>
                <TabsTrigger value="showcase">Showcase</TabsTrigger>
              </TabsList>

              <TabsContent value="identity" className="space-y-5">
                {/* Icon color tones */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Icon color</Label>
                    <span className="text-muted-foreground text-xs">{activeTone.label}</span>
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-2"
                    role="radiogroup"
                    aria-label="Icon color"
                  >
                    {AVATAR_TONES.map((tone) => {
                      const active = selectedTone === tone.id
                      return (
                        <button
                          key={tone.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={tone.label}
                          title={tone.label}
                          onClick={() => setSelectedTone(tone.id)}
                          className={cn(
                            'flex size-8 items-center justify-center rounded-full border-2 transition-transform hover:scale-105',
                            active ? 'border-foreground scale-105 shadow-sm' : 'border-transparent',
                          )}
                          style={{ background: tone.bgStyle }}
                        >
                          {active ? <Check className="size-3.5 text-white" strokeWidth={3} /> : null}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Curated vector icons */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Profile icon</Label>
                    {selectedIcon ? (
                      <button
                        type="button"
                        onClick={() => setSelectedIcon(null)}
                        className="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline"
                      >
                        Use initials instead
                      </button>
                    ) : (
                      <span className="text-muted-foreground text-xs">Using initials</span>
                    )}
                  </div>
                  <div
                    className="grid grid-cols-4 gap-2 sm:grid-cols-6"
                    role="radiogroup"
                    aria-label="Profile icon"
                  >
                    {AVATAR_ICONS.map((iconDef) => {
                      const Icon = getAvatarIconComponent(iconDef.id)
                      if (!Icon) return null
                      const selected = selectedIcon === iconDef.id
                      return (
                        <button
                          key={iconDef.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={iconDef.label}
                          title={iconDef.label}
                          onClick={() => setSelectedIcon(iconDef.id)}
                          className={cn(
                            'flex items-center justify-center rounded-xl border p-2 transition-all',
                            selected
                              ? 'border-primary bg-primary/10 ring-primary/30 ring-2'
                              : 'hover:bg-accent',
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              'flex size-9 items-center justify-center rounded-full shadow-sm transition-colors',
                              selected ? 'text-white' : 'bg-muted text-foreground',
                            )}
                            style={selected ? { background: activeTone.bgStyle } : undefined}
                          >
                            <Icon className="size-4.5" strokeWidth={2} />
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Banner themes */}
                <div className="space-y-2">
                  <Label>Banner theme</Label>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Banner theme">
                    {BANNER_THEMES.map((theme) => {
                      const selected = bannerTheme === theme.id
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setBannerTheme(theme.id)}
                          className={cn(
                            'overflow-hidden rounded-xl border text-left transition-all',
                            selected ? 'border-primary ring-primary/30 ring-2' : 'hover:border-foreground/30',
                          )}
                        >
                          <div className="relative h-10 w-full" style={{ background: theme.swatch }}>
                            {selected ? (
                              <span className="bg-background/90 text-foreground absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full shadow-sm">
                                <Check className="size-3" strokeWidth={3} />
                              </span>
                            ) : null}
                          </div>
                          <p className="px-2 py-1.5 text-xs font-medium">{theme.name}</p>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="status" className="space-y-4">
                {/* Quick-pick statuses */}
                <div className="space-y-2">
                  <Label>Quick status picks</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {STATUS_QUICK_PICKS.map((pick) => {
                      const active = statusEmoji === pick.emoji && statusText === pick.text
                      return (
                        <Button
                          key={pick.text}
                          type="button"
                          variant={active ? 'default' : 'outline'}
                          size="sm"
                          className="h-8 rounded-full text-xs"
                          onClick={() => {
                            setStatusEmoji(pick.emoji)
                            setStatusText(pick.text)
                          }}
                        >
                          <span aria-hidden>{pick.emoji}</span> {pick.text}
                        </Button>
                      )
                    })}
                  </div>
                </div>

                {/* Custom status */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="profile-status-text">Custom status</Label>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {statusText.length}/{PROFILE_LIMITS.statusMax}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      aria-label="Status emoji"
                      value={statusEmoji}
                      onChange={(event) => setStatusEmoji(event.target.value)}
                      maxLength={PROFILE_LIMITS.statusEmojiMax}
                      placeholder="🎧"
                      className="w-16 text-center text-base"
                    />
                    <Input
                      id="profile-status-text"
                      value={statusText}
                      onChange={(event) => setStatusText(event.target.value)}
                      maxLength={PROFILE_LIMITS.statusMax}
                      placeholder="What are you working on?"
                      className="flex-1"
                    />
                    {statusText || statusEmoji ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Clear status"
                        onClick={() => {
                          setStatusEmoji('')
                          setStatusText('')
                        }}
                      >
                        <X />
                      </Button>
                    ) : null}
                  </div>
                </div>

                {/* Bio */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="profile-bio">Short bio</Label>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {bio.length}/{PROFILE_LIMITS.bioMax}
                    </span>
                  </div>
                  <Textarea
                    id="profile-bio"
                    value={bio}
                    onChange={(event) => setBio(event.target.value)}
                    maxLength={PROFILE_LIMITS.bioMax}
                    rows={3}
                    placeholder="Share your study vibe, current focus goals, or what motivates you..."
                  />
                </div>
              </TabsContent>

              <TabsContent value="showcase" className="space-y-5">
                {/* Pinned badges */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="flex items-center gap-1.5">
                      <Pin className="size-3.5" /> Pinned badges
                    </Label>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {pinnedBadges.length}/{PROFILE_LIMITS.pinnedBadgesMax} selected
                    </span>
                  </div>
                  {validUnlocked.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      Unlock badges by focusing and keeping streaks alive, then pin your favorites here.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {validUnlocked.map((id) => {
                        const def = BADGE_BY_ID.get(id)!
                        const pinned = pinnedBadges.includes(id)
                        const disabled = !pinned && pinnedBadges.length >= PROFILE_LIMITS.pinnedBadgesMax
                        return (
                          <Button
                            key={id}
                            type="button"
                            variant={pinned ? 'default' : 'outline'}
                            size="sm"
                            disabled={disabled}
                            aria-pressed={pinned}
                            onClick={() => togglePinned(id)}
                            className="h-8 rounded-full text-xs"
                          >
                            <span aria-hidden>{def.emoji}</span>
                            {def.name}
                          </Button>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Privacy toggles */}
                <div className="space-y-3 border-t pt-4">
                  <Label>Public visibility</Label>
                  {VISIBILITY_OPTIONS.map((opt) => (
                    <div key={opt.key} className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{opt.label}</p>
                        <p className="text-muted-foreground text-xs">{opt.description}</p>
                      </div>
                      <Switch
                        aria-label={opt.label}
                        checked={visibility[opt.key]}
                        onCheckedChange={(checked) =>
                          setVisibility((prev) => ({ ...prev, [opt.key]: checked }))
                        }
                      />
                    </div>
                  ))}
                </div>
              </TabsContent>
            </Tabs>

            {formError ? (
              <p role="alert" className="text-destructive text-sm">
                {formError}
              </p>
            ) : null}
          </div>

          <DialogFooter className="bg-card shrink-0 border-t px-6 py-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={updateProfile.isPending}>
              {updateProfile.isPending ? <Loader2 className="animate-spin" /> : null}
              Save profile
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
