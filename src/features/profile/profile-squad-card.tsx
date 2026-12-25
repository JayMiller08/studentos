import { Flame, ShieldCheck, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SectionCard } from '@/components/ui/section-card'
import { ProfileAvatar } from '@/features/profile/profile-avatar'
import { SQUAD_MAX } from '@/lib/squads'
import type { PublicSquadMate } from '@/services/squad-service'

export interface ProfileSquadCardProps {
  inSquad: boolean
  squadName: string | null
  squadMemberCount: number
  squadMates: PublicSquadMate[]
  isAuthenticated: boolean
  isOwner?: boolean
  onRequireAuth?: () => void
  className?: string
}

/**
 * Connected social graph card: shows squad affiliation, live focusing count,
 * and clickable teammate links (signed-in users only, for anti-scraping privacy).
 */
export function ProfileSquadCard({
  inSquad,
  squadName,
  squadMemberCount,
  squadMates,
  isAuthenticated,
  isOwner = false,
  onRequireAuth,
  className,
}: ProfileSquadCardProps) {
  const liveMates = squadMates.filter((m) => m.isFocusing).length

  return (
    <SectionCard
      icon={Users}
      title="Squad"
      description={
        inSquad
          ? `${squadMemberCount} of ${SQUAD_MAX} members${liveMates > 0 ? ` · ${liveMates} focusing live` : ''}`
          : 'Not in a squad yet'
      }
      action={
        isOwner ? (
          <Button asChild variant="ghost" size="sm">
            <Link to="/app/squad">{inSquad ? 'Open' : 'Find'}</Link>
          </Button>
        ) : undefined
      }
      className={className}
    >
      {!inSquad ? (
        <div className="space-y-3">
          <p className="text-muted-foreground text-sm">
            {isOwner
              ? 'Start or join a small accountability squad of 3 to 6 friends.'
              : 'Open to direct squad invitations from friends.'}
          </p>
          {isOwner ? (
            <Button asChild variant="outline" size="sm" className="w-full">
              <Link to="/app/squad">Go to Squads</Link>
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="bg-league/8 border-league/25 flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5">
            <p className="font-display truncate text-sm font-semibold">{squadName ?? 'Study Squad'}</p>
            <Badge variant="muted" className="shrink-0 tabular-nums">
              {squadMemberCount}/{SQUAD_MAX}
            </Badge>
          </div>

          {isAuthenticated && squadMates.length > 0 ? (
            <ul className="space-y-2">
              {squadMates.map((mate) => (
                <li key={mate.handle}>
                  <Link
                    to={`/u/${encodeURIComponent(mate.handle)}`}
                    className="hover:bg-accent flex items-center gap-2.5 rounded-lg p-1.5 transition-colors"
                  >
                    <ProfileAvatar
                      handle={mate.handle}
                      avatarUrl={mate.avatarUrl}
                      avatarPreset={mate.avatarPreset}
                      size="sm"
                      isFocusing={mate.isFocusing}
                      streak={mate.streak}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">@{mate.handle}</p>
                      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                        {mate.isFocusing ? (
                          <span className="text-success font-medium">
                            {mate.focusMode === 'deep_work' ? 'Deep work' : 'Pomodoro'}
                          </span>
                        ) : (
                          <span>Lvl {mate.level}</span>
                        )}
                      </p>
                    </div>
                    {mate.streak > 0 ? (
                      <span className="text-streak inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums">
                        <Flame aria-hidden className="size-3.5" />
                        {mate.streak}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : !isAuthenticated ? (
            <p className="text-muted-foreground flex items-start gap-1.5 text-xs">
              <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <span>
                <Link
                  to="/auth/login"
                  onClick={onRequireAuth}
                  className="text-primary font-medium underline-offset-4 hover:underline"
                >
                  Sign in
                </Link>{' '}
                to browse squadmates.
              </span>
            </p>
          ) : (
            <p className="text-muted-foreground text-xs">No other teammates in this squad yet.</p>
          )}
        </div>
      )}
    </SectionCard>
  )
}
