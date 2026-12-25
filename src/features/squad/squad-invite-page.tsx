import { ArrowLeft, Flame, Loader2, ShieldCheck, Trophy, UserPlus, Users } from 'lucide-react'
import * as React from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/app/providers/auth-provider'
import { Aurora } from '@/components/aurora'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useJoinSquad, useMySquad, useSquadInvitePreview } from '@/features/squad/hooks'
import { setPendingRedirect } from '@/lib/pending-redirect'
import { formatCode, handleProblem, normalizeCode } from '@/lib/squads'

export function SquadInvitePage() {
  const { code = '' } = useParams()
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const byHandle = searchParams.get('by')
  const normalizedCode = normalizeCode(code)

  const { status, profile } = useAuth()
  const preview = useSquadInvitePreview(normalizedCode, byHandle)
  const mySquad = useMySquad()
  const join = useJoinSquad()

  const handleInputId = React.useId()
  const [handle, setHandle] = React.useState(profile?.handle ?? '')
  const prefilledRef = React.useRef(Boolean(profile?.handle))
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!prefilledRef.current && profile?.handle) {
      prefilledRef.current = true
      setHandle((current) => current || profile.handle || '')
    }
  }, [profile?.handle])

  function rememberAndAuth() {
    setPendingRedirect(`${location.pathname}${location.search}`)
  }

  function submitJoin(event: React.FormEvent) {
    event.preventDefault()
    const problem = handleProblem(handle)
    setError(problem)
    if (problem) return

    join.mutate(
      { code: normalizedCode, handle },
      {
        onSuccess: () => navigate('/app/squad', { replace: true }),
        onError: (err) => setError(err instanceof Error ? err.message : 'Unable to join squad.'),
      },
    )
  }

  const data = preview.data

  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <Aurora />
      <header className="mx-auto flex h-16 w-full max-w-2xl items-center justify-between px-4">
        <Link to={status === 'authenticated' ? '/app/squad' : '/'} className="flex items-center gap-2">
          <Logo />
        </Link>
        {status === 'authenticated' ? (
          <Button asChild variant="ghost" size="sm">
            <Link to="/app/squad">
              <ArrowLeft /> Back to Squad
            </Link>
          </Button>
        ) : (
          <Button asChild variant="outline" size="sm" onClick={rememberAndAuth}>
            <Link to="/auth/login">Sign in</Link>
          </Button>
        )}
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 items-center px-4 py-8">
        <Card className="shadow-e3 w-full">
          {preview.isLoading ? (
            <CardContent className="flex items-center justify-center py-14">
              <Loader2 className="text-muted-foreground size-6 animate-spin" />
            </CardContent>
          ) : !data ? (
            <>
              <CardHeader className="text-center">
                <CardTitle>Invite link not found</CardTitle>
                <CardDescription>
                  No squad matches code <span className="font-mono">{formatCode(normalizedCode)}</span>. It may have been reset.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex justify-center">
                <Button asChild variant="outline">
                  <Link to={status === 'authenticated' ? '/app/squad' : '/'}>
                    {status === 'authenticated' ? 'Go to Squad' : 'Go home'}
                  </Link>
                </Button>
              </CardContent>
            </>
          ) : (
            <>
              <CardHeader className="text-center">
                <p className="text-muted-foreground flex items-center justify-center gap-1.5 text-xs font-semibold tracking-[0.14em] uppercase">
                  <Users aria-hidden className="text-league size-3.5" /> Squad invitation
                </p>
                <CardTitle className="font-display text-2xl">{data.squadName}</CardTitle>
                <CardDescription className="space-y-1">
                  <span className="block">
                    {data.memberCount} of {data.maxMembers} members
                    {data.isFull ? ' · Full' : ''}
                  </span>
                  {data.inviterHandle ? (
                    <span className="inline-flex flex-wrap items-center justify-center gap-2 text-xs">
                      <span>Invited by @{data.inviterHandle}</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Trophy aria-hidden className="text-xp size-3.5" /> Lv. {data.inviterLevel}
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <Flame aria-hidden className="text-streak size-3.5" /> {data.inviterStreak}d
                      </span>
                    </span>
                  ) : null}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {data.isFull ? (
                  <p className="text-muted-foreground text-center text-sm">
                    This squad is already full ({data.maxMembers} of {data.maxMembers}).
                  </p>
                ) : status === 'authenticated' ? (
                  mySquad.data ? (
                    <div className="space-y-2 text-center">
                      <p className="text-muted-foreground text-sm">
                        You&apos;re already in <span className="text-foreground font-medium">{mySquad.data.name}</span>.
                        Leave it first if you want to join {data.squadName}.
                      </p>
                      <Button asChild variant="outline" className="w-full">
                        <Link to="/app/squad">Open my squad</Link>
                      </Button>
                    </div>
                  ) : (
                    <form onSubmit={submitJoin} noValidate className="space-y-3">
                      <div className="space-y-1.5">
                        <Label htmlFor={handleInputId}>Your squad handle</Label>
                        <Input
                          id={handleInputId}
                          value={handle}
                          onChange={(event) => setHandle(event.target.value)}
                          maxLength={20}
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="e.g. night_owl"
                        />
                        <p className="text-muted-foreground text-xs">
                          3 to 20 letters, numbers, or underscores. Shown instead of your real name.
                        </p>
                      </div>
                      {error ? (
                        <p role="alert" className="text-destructive text-sm">
                          {error}
                        </p>
                      ) : null}
                      <Button type="submit" className="w-full" disabled={join.isPending}>
                        {join.isPending ? <Loader2 className="animate-spin" /> : <UserPlus />}
                        Join {data.squadName}
                      </Button>
                    </form>
                  )
                ) : (
                  <div className="space-y-2">
                    <Button asChild className="w-full" onClick={rememberAndAuth}>
                      <Link to="/auth/register">Create free account &amp; join</Link>
                    </Button>
                    <Button asChild variant="outline" className="w-full" onClick={rememberAndAuth}>
                      <Link to="/auth/login">Sign in to join</Link>
                    </Button>
                  </div>
                )}

                <p className="text-muted-foreground flex items-center justify-center gap-1.5 border-t pt-3 text-center text-xs">
                  <ShieldCheck aria-hidden className="size-3.5 shrink-0" />
                  Handle-only accountability — no real names, emails, or free-text chat.
                </p>
              </CardContent>
            </>
          )}
        </Card>
      </main>
    </div>
  )
}
