import { ArrowLeft, Check, Copy, Flame, ImageDown, Loader2, Share2, ShieldCheck, Trophy, UserPlus, Users } from 'lucide-react'
import * as React from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { Aurora } from '@/components/aurora'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useMySquad, usePublicProfile, useSendSquadInvite } from '@/features/squad/hooks'
import { QrCodeSvg } from '@/features/squad/qr-code-svg'
import { setPendingRedirect } from '@/lib/pending-redirect'
import { renderQrCardPng, shareQrCardImage } from '@/lib/qr-card'
import { buildProfileLink, shareOrCopyLink } from '@/lib/squad-invites'

export function PublicProfilePage() {
  const { handle = '' } = useParams()
  const location = useLocation()
  const { status } = useAuth()
  const profileQuery = usePublicProfile(handle)
  const mySquad = useMySquad()
  const sendInvite = useSendSquadInvite()

  const [copied, setCopied] = React.useState(false)
  const [sharingQr, setSharingQr] = React.useState(false)
  const [inviteError, setInviteError] = React.useState<string | null>(null)
  const [invited, setInvited] = React.useState(false)

  const profileUrl = buildProfileLink(profileQuery.data?.handle ?? handle)

  function rememberAndAuth() {
    setPendingRedirect(`${location.pathname}${location.search}`)
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(profileUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast(`Could not copy. Link: ${profileUrl}`)
    }
  }

  async function shareProfile() {
    const data = profileQuery.data
    if (!data) return
    const result = await shareOrCopyLink({
      title: `@${data.handle} on StudentOS`,
      text: `Find @${data.handle} on StudentOS (Level ${data.level} · ${data.streak} day streak).`,
      url: profileUrl,
    })
    if (result === 'copied') toast.success('Profile link copied.')
  }

  async function shareQr() {
    const data = profileQuery.data
    if (!data) return
    setSharingQr(true)
    try {
      const blob = await renderQrCardPng({
        url: profileUrl,
        handle: `@${data.handle}`,
        subtitle: data.squadName ? `Member of ${data.squadName}` : 'Invite me to your squad',
        statLine: `Level ${data.level} · ${data.streak} day streak`,
        footerText: profileUrl.replace(/^https?:\/\//, ''),
        badgeText: 'StudentOS Profile',
      })
      const outcome = await shareQrCardImage(
        blob,
        `studentos-${data.handle}.png`,
        `@${data.handle} on StudentOS`,
        `Scan to invite @${data.handle} to your StudentOS squad.`,
      )
      if (outcome === 'downloaded') toast.success('QR image saved.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not export QR image.')
    } finally {
      setSharingQr(false)
    }
  }

  function invite() {
    const target = profileQuery.data?.handle
    if (!target) return
    setInviteError(null)
    sendInvite.mutate(target, {
      onSuccess: () => setInvited(true),
      onError: (err) => setInviteError(err instanceof Error ? err.message : 'Could not send invite.'),
    })
  }

  const data = profileQuery.data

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
          {profileQuery.isLoading ? (
            <CardContent className="flex items-center justify-center py-14">
              <Loader2 className="text-muted-foreground size-6 animate-spin" />
            </CardContent>
          ) : !data ? (
            <>
              <CardHeader className="text-center">
                <CardTitle>Profile not found</CardTitle>
                <CardDescription>
                  No StudentOS member currently uses @{handle}. Check the spelling or ask them for a fresh link.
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
              <CardHeader className="items-center text-center">
                <QrCodeSvg value={profileUrl} label={`QR code for @${data.handle}`} className="mb-2" />
                <CardTitle className="font-display text-2xl">@{data.handle}</CardTitle>
                <CardDescription className="flex flex-wrap items-center justify-center gap-3 pt-1 text-sm">
                  <span className="inline-flex items-center gap-1">
                    <Trophy aria-hidden className="text-xp size-4" /> Level {data.level}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Flame aria-hidden className="text-streak size-4" /> {data.streak} day streak
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users aria-hidden className="text-league size-4" />{' '}
                    {data.inSquad ? data.squadName ?? 'In a squad' : 'Looking for a squad'}
                  </span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {data.isMe ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => void copyLink()}>
                      {copied ? <Check /> : <Copy />}
                      {copied ? 'Copied link' : 'Copy profile link'}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => void shareProfile()}>
                      <Share2 /> Share profile
                    </Button>
                    <Button variant="outline" size="sm" disabled={sharingQr} onClick={() => void shareQr()}>
                      {sharingQr ? <Loader2 className="animate-spin" /> : <ImageDown />}
                      Share QR image
                    </Button>
                  </div>
                ) : status === 'authenticated' ? (
                  mySquad.data ? (
                    data.inSquad ? (
                      <p className="text-muted-foreground text-center text-sm">
                        @{data.handle} is already in a squad.
                      </p>
                    ) : invited ? (
                      <p className="text-success text-center text-sm font-medium">
                        Invitation sent to @{data.handle} for {mySquad.data.name}.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <Button className="w-full" disabled={sendInvite.isPending} onClick={invite}>
                          {sendInvite.isPending ? <Loader2 className="animate-spin" /> : <UserPlus />}
                          Invite @{data.handle} to {mySquad.data.name}
                        </Button>
                        {inviteError ? (
                          <p role="alert" className="text-destructive text-center text-sm">
                            {inviteError}
                          </p>
                        ) : null}
                      </div>
                    )
                  ) : (
                    <div className="space-y-2 text-center">
                      <p className="text-muted-foreground text-sm">
                        Start a squad first to send @{data.handle} a direct invite.
                      </p>
                      <Button asChild className="w-full">
                        <Link to="/app/squad">Go to Squad</Link>
                      </Button>
                    </div>
                  )
                ) : (
                  <div className="space-y-2">
                    <Button asChild className="w-full" onClick={rememberAndAuth}>
                      <Link to="/auth/login">Sign in to invite @{data.handle}</Link>
                    </Button>
                    <Button asChild variant="outline" className="w-full" onClick={rememberAndAuth}>
                      <Link to="/auth/register">Create free account</Link>
                    </Button>
                  </div>
                )}

                <p className="text-muted-foreground flex items-center justify-center gap-1.5 border-t pt-3 text-center text-xs">
                  <ShieldCheck aria-hidden className="size-3.5 shrink-0" />
                  Handle and progress only — real names and emails are never shown.
                </p>
              </CardContent>
            </>
          )}
        </Card>
      </main>
    </div>
  )
}
