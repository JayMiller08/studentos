import { ArrowLeft, Loader2, Pencil } from 'lucide-react'
import * as React from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { Aurora } from '@/components/aurora'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useSendProfileKudos } from '@/features/profile/hooks'
import { SocialProfileView } from '@/features/profile/social-profile-view'
import {
  useMySquad,
  usePublicProfile,
  useSendSquadInvite,
  useSendSquadNudge,
} from '@/features/squad/hooks'
import { setPendingRedirect } from '@/lib/pending-redirect'
import type { SquadNudgeKind } from '@/lib/squads'
import type { ProfileKudosKind } from '@/types/models'

export function PublicProfilePage() {
  const { handle = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { status } = useAuth()
  const profileQuery = usePublicProfile(handle)
  const mySquad = useMySquad()
  const sendInvite = useSendSquadInvite()
  const sendNudge = useSendSquadNudge()
  const sendKudos = useSendProfileKudos(profileQuery.data?.handle ?? handle)

  const [inviteError, setInviteError] = React.useState<string | null>(null)
  const [invited, setInvited] = React.useState(false)

  const isAuthenticated = status === 'authenticated'
  const data = profileQuery.data

  function rememberAndAuth() {
    setPendingRedirect(`${location.pathname}${location.search}`)
  }

  function invite() {
    const target = data?.handle
    if (!target) return
    setInviteError(null)
    sendInvite.mutate(target, {
      onSuccess: () => setInvited(true),
      onError: (err) => setInviteError(err instanceof Error ? err.message : 'Could not send invite.'),
    })
  }

  function nudge(kind: SquadNudgeKind) {
    const target = data?.handle
    if (!target) return
    sendNudge.mutate({ targetHandle: target, kind })
  }

  function react(kind: ProfileKudosKind) {
    sendKudos.mutate(kind, {
      onError: (err) => toast.error(err instanceof Error ? err.message : 'Could not send kudos.'),
    })
  }

  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <Aurora />
      <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-2 px-4">
        <Link to={isAuthenticated ? '/app/profile' : '/'} className="flex items-center gap-2">
          <Logo />
        </Link>
        <div className="flex items-center gap-2">
          {isAuthenticated ? (
            <>
              {data?.isMe ? (
                <Button asChild size="sm">
                  <Link to="/app/profile">
                    <Pencil /> Edit in app
                  </Link>
                </Button>
              ) : null}
              <Button asChild variant="ghost" size="sm">
                <Link to="/app/squad">
                  <ArrowLeft /> Back to Squad
                </Link>
              </Button>
            </>
          ) : (
            <Button asChild variant="outline" size="sm" onClick={rememberAndAuth}>
              <Link to="/auth/login">Sign in</Link>
            </Button>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-6 pb-12">
        {profileQuery.isLoading ? (
          <Card className="shadow-e3 mx-auto my-auto w-full max-w-lg">
            <CardContent className="flex items-center justify-center py-16">
              <Loader2 className="text-muted-foreground size-6 animate-spin" />
            </CardContent>
          </Card>
        ) : !data ? (
          <Card className="shadow-e3 mx-auto my-auto w-full max-w-lg">
            <CardHeader className="text-center">
              <CardTitle>Profile not found</CardTitle>
              <CardDescription>
                No StudentOS member currently uses @{handle}. Check the spelling or ask them for a
                fresh link.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex justify-center">
              <Button asChild variant="outline">
                <Link to={isAuthenticated ? '/app/squad' : '/'}>
                  {isAuthenticated ? 'Go to Squad' : 'Go home'}
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <SocialProfileView
            data={data}
            isOwnerMode={data.isMe}
            isAuthenticated={isAuthenticated}
            mySquadName={mySquad.data?.name ?? null}
            invited={invited}
            invitePending={sendInvite.isPending}
            inviteError={inviteError}
            kudosPending={sendKudos.isPending}
            nudgePending={sendNudge.isPending}
            onCustomize={data.isMe ? () => navigate('/app/profile') : undefined}
            onSendKudos={react}
            onInvite={invite}
            onNudge={nudge}
            onRequireAuth={rememberAndAuth}
          />
        )}
      </main>
    </div>
  )
}
