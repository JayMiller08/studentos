import { format, formatDistanceToNow, parseISO } from 'date-fns'
import {
  Check,
  Copy,
  Download,
  Flame,
  ImageDown,
  Link2,
  Loader2,
  LogOut,
  Mail,
  Pencil,
  QrCode,
  RefreshCw,
  Send,
  Settings2,
  Share2,
  ShieldCheck,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import * as React from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { HeroCard } from '@/components/ui/hero-card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CardSkeleton, ListSkeleton } from '@/components/ui/page-skeleton'
import { SectionCard } from '@/components/ui/section-card'
import { StatTile } from '@/components/ui/stat-tile'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  useMyFriends,
  useRespondFriendRequest,
  useSendFriendRequest,
} from '@/features/friends/hooks'
import { ConfirmDialog } from '@/features/squad/confirm-dialog'
import {
  useCancelSquadInvite,
  useLeaveSquad,
  useMySquad,
  useNewSquadCode,
  usePublicProfile,
  useRemoveSquadMember,
  useRenameSquad,
  useRespondSquadInvite,
  useSendSquadInvite,
  useSendSquadNudge,
  useSquadActivity,
  useSquadBoard,
  useSquadInvitations,
} from '@/features/squad/hooks'
import { ProfileShareCard } from '@/features/squad/profile-share-card'
import { QrCodeSvg } from '@/features/squad/qr-code-svg'
import { QrScannerDialog } from '@/features/squad/qr-scanner-dialog'
import { JoinSquadForm, StartSquadForm } from '@/features/squad/squad-forms'
import { SquadQuestsCard } from '@/features/squad/squad-quests-card'
import { SquadStandings } from '@/features/squad/squad-standings'
import { useSquadChannel } from '@/features/squad/use-squad-presence'
import { downloadBlob, renderQrCardPng, shareQrCardImage } from '@/lib/qr-card'
import {
  buildSquadInviteLink,
  parseScannedInvite,
  shareOrCopyLink,
  type ParsedInvite,
} from '@/lib/squad-invites'
import {
  formatCode,
  handleProblem,
  nameProblem,
  ordinal,
  rankStandings,
  SQUAD_MAX,
  SQUAD_MIN,
  SQUAD_NAME_LENGTH,
  SQUAD_NUDGE_META,
  studyWeek,
} from '@/lib/squads'
import type { FriendEntry } from '@/services/friends-service'
import type { MySquad, SquadInvitation } from '@/services/squad-service'

function PrivacyNote() {
  return (
    <SectionCard data-tour="squad-privacy" icon={ShieldCheck} title="What your squad sees">
      <ul className="text-muted-foreground space-y-2 text-sm">
        <li>
          <span className="text-foreground font-medium">Your handle,</span> never your name or email.
        </li>
        <li>
          <span className="text-foreground font-medium">Your weekly XP and streak,</span> computed on
          the server so nobody&apos;s numbers can be typed in.
        </li>
        <li>
          <span className="text-foreground font-medium">Your live focus status</span> (Pomodoro or Deep
          work), which you can turn off anytime in Settings.
        </li>
        <li>
          <span className="text-foreground font-medium">Preset nudges</span> — cheers, focus invites, and
          streak nudges (rate-limited, no free-text chat, zero XP). Nothing else is ever shared.
        </li>
      </ul>
    </SectionCard>
  )
}

function IncomingInvitesCard({ invitations }: { invitations: SquadInvitation[] }) {
  const { profile } = useAuth()
  const respond = useRespondSquadInvite()
  const inputId = React.useId()
  const [handle, setHandle] = React.useState(profile?.handle ?? '')
  const prefilledRef = React.useRef(Boolean(profile?.handle))
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!prefilledRef.current && profile?.handle) {
      prefilledRef.current = true
      setHandle((current) => current || profile.handle || '')
    }
  }, [profile?.handle])

  if (invitations.length === 0) return null

  function accept(invite: SquadInvitation) {
    const chosen = handle.trim() || profile?.handle || ''
    const problem = handleProblem(chosen)
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    respond.mutate(
      { inviteId: invite.id, action: 'accept', handle: chosen },
      {
        onError: (err) => setError(err instanceof Error ? err.message : 'Unable to accept invitation.'),
      },
    )
  }

  return (
    <SectionCard
      className="border-primary/30 bg-primary/4"
      icon={Mail}
      title="Squad invitations"
      description="Friends invited you directly. Accept to join instantly or decline."
    >
      <div className="space-y-3">
        {!profile?.handle ? (
          <div className="space-y-1.5">
            <Label htmlFor={inputId}>Choose your handle before accepting</Label>
            <Input
              id={inputId}
              value={handle}
              onChange={(event) => setHandle(event.target.value)}
              maxLength={20}
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. night_owl"
            />
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}

        <ul className="space-y-2">
          {invitations.map((invite) => (
            <li
              key={invite.id}
              className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
            >
              <div className="min-w-0">
                <p className="font-medium break-words">{invite.squadName}</p>
                <p className="text-muted-foreground text-xs">
                  Invited by{' '}
                  <Link
                    to={`/u/${encodeURIComponent(invite.inviterHandle)}`}
                    className="text-foreground font-medium underline-offset-4 hover:underline"
                  >
                    @{invite.inviterHandle}
                  </Link>{' '}
                  · {invite.memberCount} of {SQUAD_MAX} members ·{' '}
                  {formatDistanceToNow(parseISO(invite.createdAt), { addSuffix: true })}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={respond.isPending || invite.isFull}
                  onClick={() => accept(invite)}
                >
                  <Check /> Accept
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={respond.isPending}
                  onClick={() => respond.mutate({ inviteId: invite.id, action: 'decline' })}
                >
                  <X /> Decline
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  )
}

function IncomingFriendRequestsCard({ requests }: { requests: FriendEntry[] }) {
  const respond = useRespondFriendRequest()
  if (requests.length === 0) return null

  return (
    <SectionCard
      className="border-primary/25 bg-primary/4"
      icon={UserPlus}
      title="Friend requests"
      description="Accept to add them to your private friends list on your profile."
    >
      <ul className="space-y-2">
        {requests.map((req) => (
          <li
            key={req.friendshipId}
            className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
          >
            <div className="min-w-0">
              <Link
                to={`/u/${encodeURIComponent(req.handle)}`}
                className="hover:text-primary font-medium underline-offset-4 hover:underline"
              >
                @{req.handle}
              </Link>
              <p className="text-muted-foreground text-xs">
                Level {req.level}
                {req.streak > 0 ? ` · ${req.streak} day streak` : ''} ·{' '}
                {formatDistanceToNow(parseISO(req.createdAt), { addSuffix: true })}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={respond.isPending}
                onClick={() =>
                  respond.mutate({ friendshipId: req.friendshipId, action: 'accept' })
                }
              >
                <Check /> Accept
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={respond.isPending}
                onClick={() =>
                  respond.mutate({ friendshipId: req.friendshipId, action: 'decline' })
                }
              >
                <X /> Decline
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}

function ScanInviteConfirmDialog({
  handle,
  squadName,
  onClose,
}: {
  handle: string | null
  squadName: string
  onClose: () => void
}) {
  const preview = usePublicProfile(handle)
  const sendInvite = useSendSquadInvite()
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    setError(null)
  }, [handle])

  const data = preview.data

  function send() {
    if (!data?.handle) return
    setError(null)
    sendInvite.mutate(data.handle, {
      onSuccess: () => onClose(),
      onError: (err) => setError(err instanceof Error ? err.message : 'Unable to send invite.'),
    })
  }

  return (
    <Dialog open={Boolean(handle)} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Invite friend to {squadName}</DialogTitle>
          <DialogDescription>Review their handle-only profile before sending a squad invite.</DialogDescription>
        </DialogHeader>

        {!handle ? null : preview.isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="text-muted-foreground size-6 animate-spin" />
          </div>
        ) : !data ? (
          <p className="text-muted-foreground py-4 text-sm">
            No StudentOS member currently uses @{handle}. Check the code and try again.
          </p>
        ) : (
          <div className="space-y-3 py-2">
            <div className="bg-muted/60 rounded-xl border p-4 text-center">
              <p className="font-display text-xl font-semibold">@{data.handle}</p>
              <p className="text-muted-foreground mt-1 flex items-center justify-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1">
                  <Trophy aria-hidden className="text-xp size-3.5" /> Level {data.level}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Flame aria-hidden className="text-streak size-3.5" /> {data.streak} day streak
                </span>
              </p>
              {data.inSquad ? (
                <p className="text-muted-foreground mt-2 text-xs">
                  Already in {data.squadName ?? 'another squad'}.
                </p>
              ) : null}
            </div>
            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {data && !data.inSquad && !data.isMe ? (
            <Button disabled={sendInvite.isPending} onClick={send}>
              {sendInvite.isPending ? <Loader2 className="animate-spin" /> : <UserPlus />}
              Send squad invite
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function InviteCard({
  squad,
  outgoingInvites,
  friends,
  onOpenScanner,
}: {
  squad: MySquad
  outgoingInvites: SquadInvitation[]
  friends: FriendEntry[]
  onOpenScanner: () => void
}) {
  const newCode = useNewSquadCode()
  const sendInvite = useSendSquadInvite()
  const cancelInvite = useCancelSquadInvite()
  const friendInputId = React.useId()

  const [copied, setCopied] = React.useState<'code' | 'link' | null>(null)
  const [exporting, setExporting] = React.useState<'share' | 'download' | null>(null)
  const [friendInput, setFriendInput] = React.useState('')
  const [friendError, setFriendError] = React.useState<string | null>(null)
  const copyTimerRef = React.useRef<number | null>(null)

  const code = formatCode(squad.joinCode)
  const inviteUrl = buildSquadInviteLink(squad.joinCode, squad.handle)
  const full = squad.memberCount >= SQUAD_MAX
  const outgoingHandles = React.useMemo(
    () => new Set(outgoingInvites.map((invite) => invite.inviteeHandle.toLowerCase())),
    [outgoingInvites],
  )
  const invitableFriends = React.useMemo(
    () => friends.filter((friend) => !friend.inSquad),
    [friends],
  )

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    }
  }, [])

  async function copy(kind: 'code' | 'link', value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(kind)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopied(null), 2000)
    } catch {
      toast(`Couldn't copy it. It is ${value}.`)
    }
  }

  async function shareInviteLink() {
    const result = await shareOrCopyLink({
      title: `Join ${squad.name} on StudentOS`,
      text: `Join my accountability squad "${squad.name}" on StudentOS (code ${code}).`,
      url: inviteUrl,
    })
    if (result === 'copied') toast.success('Squad invite link copied.')
    else if (result === 'failed') toast(`Couldn't share. Link: ${inviteUrl}`)
  }

  async function exportSquadQr(mode: 'share' | 'download') {
    setExporting(mode)
    try {
      const blob = await renderQrCardPng({
        url: inviteUrl,
        handle: squad.name,
        subtitle: `Invited by @${squad.handle}`,
        statLine: `${squad.memberCount} of ${SQUAD_MAX} members · Accountability Squad`,
        footerText: `Code: ${code}`,
        badgeText: 'Join My Squad',
      })
      const slug = squad.joinCode.toLowerCase()
      const filename = `studentos-squad-${slug}.png`
      if (mode === 'download') {
        downloadBlob(blob, filename)
        toast.success('Squad QR image saved.')
      } else {
        const outcome = await shareQrCardImage(
          blob,
          filename,
          `Join ${squad.name} on StudentOS`,
          `Scan this QR code or use code ${code} to join ${squad.name}.`,
        )
        if (outcome === 'downloaded') {
          toast.success('Squad QR image saved (file sharing is unavailable on this browser).')
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not export QR image.')
    } finally {
      setExporting(null)
    }
  }

  function submitFriendInvite(event: React.FormEvent) {
    event.preventDefault()
    setFriendError(null)
    const raw = friendInput.trim()
    const parsed = parseScannedInvite(raw)
    const handle = parsed?.kind === 'profile' ? parsed.handle : raw.replace(/^@/, '').trim()
    const problem = handleProblem(handle)
    if (problem) {
      setFriendError('Enter a valid @handle or paste a friend’s profile link.')
      return
    }
    sendInvite.mutate(handle, {
      onSuccess: () => setFriendInput(''),
      onError: (err) => setFriendError(err instanceof Error ? err.message : 'Could not send invite.'),
    })
  }

  return (
    <SectionCard
      data-tour="squad-invite"
      icon={UserPlus}
      title="Invite"
      description={
        full
          ? `The squad is full: ${SQUAD_MAX} of ${SQUAD_MAX}.`
          : 'Share a QR/link or scan a friend’s profile QR to invite them directly.'
      }
    >
      <Tabs defaultValue="qr" className="space-y-4">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="qr">Squad QR &amp; Link</TabsTrigger>
          <TabsTrigger value="friend">Invite Friend</TabsTrigger>
        </TabsList>

        <TabsContent value="qr" className="space-y-4">
          <div className="flex flex-col items-center gap-3">
            <QrCodeSvg value={inviteUrl} label={`QR code to join ${squad.name}`} />
            <p className="bg-muted rounded-lg px-3 py-1.5 font-mono text-lg font-semibold tracking-[0.2em] tabular-nums">
              <span className="sr-only">Squad code: </span>
              {code}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void copy('code', code)} aria-live="polite">
              {copied === 'code' ? <Check /> : <Copy />}
              {copied === 'code' ? 'Copied' : 'Copy'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => void copy('link', inviteUrl)} aria-live="polite">
              {copied === 'link' ? <Check /> : <Link2 />}
              {copied === 'link' ? 'Copied link' : 'Copy link'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => void shareInviteLink()}>
              <Share2 /> Share link
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={exporting !== null}
              onClick={() => void exportSquadQr('share')}
            >
              {exporting === 'share' ? <Loader2 className="animate-spin" /> : <ImageDown />}
              Share QR image
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={exporting !== null}
              onClick={() => void exportSquadQr('download')}
            >
              {exporting === 'download' ? <Loader2 className="animate-spin" /> : <Download />}
              Save PNG
            </Button>
            {squad.role === 'owner' ? (
              <ConfirmDialog
                trigger={
                  <Button variant="ghost" size="sm" disabled={newCode.isPending}>
                    <RefreshCw /> New code
                  </Button>
                }
                title="Make a new code?"
                description="The current code and invite link stop working straight away. Nobody already in the squad is removed."
                confirmLabel="Make a new code"
                onConfirm={() => newCode.mutate()}
              />
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="friend" className="space-y-4">
          <Button type="button" className="w-full" disabled={full} onClick={onOpenScanner}>
            <QrCode /> Scan friend&apos;s QR code
          </Button>

          <form onSubmit={submitFriendInvite} noValidate className="space-y-2">
            <Label htmlFor={friendInputId}>Friend&apos;s @handle or profile link</Label>
            <div className="flex gap-2">
              <Input
                id={friendInputId}
                value={friendInput}
                onChange={(event) => setFriendInput(event.target.value)}
                placeholder="@zola_dev or /u/zola_dev"
                autoComplete="off"
                spellCheck={false}
                disabled={full}
              />
              <Button type="submit" variant="outline" disabled={full || sendInvite.isPending}>
                {sendInvite.isPending ? <Loader2 className="animate-spin" /> : <UserPlus />}
                Invite
              </Button>
            </div>
            {friendError ? (
              <p role="alert" className="text-destructive text-sm">
                {friendError}
              </p>
            ) : null}
            <p className="text-muted-foreground text-xs">
              They&apos;ll receive a notification to accept or decline, and you&apos;ll be notified when they accept.
            </p>
          </form>

          {invitableFriends.length > 0 ? (
            <div className="space-y-2 border-t pt-3">
              <p className="text-muted-foreground text-xs font-medium">From your friends</p>
              <ul className="space-y-1.5">
                {invitableFriends.map((friend) => {
                  const alreadyPending = outgoingHandles.has(friend.handle.toLowerCase())
                  return (
                    <li key={friend.friendshipId} className="flex items-center justify-between gap-2 text-sm">
                      <Link
                        to={`/u/${encodeURIComponent(friend.handle)}`}
                        className="hover:text-primary truncate font-medium underline-offset-4 hover:underline"
                      >
                        @{friend.handle}
                      </Link>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        disabled={full || alreadyPending || sendInvite.isPending}
                        onClick={() => sendInvite.mutate(friend.handle)}
                      >
                        {alreadyPending ? 'Invited' : 'Invite'}
                      </Button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : null}

          {outgoingInvites.length > 0 ? (
            <div className="space-y-2 border-t pt-3">
              <p className="text-muted-foreground text-xs font-medium">
                Pending invites ({outgoingInvites.length})
              </p>
              <ul className="space-y-1.5">
                {outgoingInvites.map((invite) => (
                  <li key={invite.id} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <span className="block truncate font-medium">@{invite.inviteeHandle}</span>
                      <span className="text-muted-foreground block text-[11px]">
                        Waiting · {formatDistanceToNow(parseISO(invite.createdAt), { addSuffix: true })}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      disabled={cancelInvite.isPending}
                      onClick={() => cancelInvite.mutate(invite.id)}
                    >
                      Cancel
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </TabsContent>
      </Tabs>
    </SectionCard>
  )
}

function SettingsCard({ squad, onUpdate }: { squad: MySquad; onUpdate: () => void }) {
  const rename = useRenameSquad()
  const leave = useLeaveSquad()
  const id = React.useId()
  const [renameOpen, setRenameOpen] = React.useState(false)
  const [name, setName] = React.useState(squad.name)
  const [problem, setProblem] = React.useState<string | null>(null)
  const owner = squad.role === 'owner'
  const last = squad.memberCount === 1

  React.useEffect(() => {
    if (renameOpen) {
      setName(squad.name)
      setProblem(null)
    }
  }, [renameOpen, squad.name])

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const found = nameProblem(name)
    setProblem(found)
    if (!found) {
      rename.mutate(name, {
        onSuccess: () => {
          toast.success('Squad renamed.')
          setRenameOpen(false)
          onUpdate()
        },
        onError: (error) => setProblem(error instanceof Error ? error.message : 'Unable to rename squad.'),
      })
    }
  }

  return (
    <SectionCard icon={Settings2} title="Squad settings">
      <div className="space-y-4">
        {owner ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
            <div className="min-w-0">
              <p className="text-muted-foreground text-xs font-medium">Squad name</p>
              <p className="truncate text-sm font-semibold">{squad.name}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRenameOpen(true)}
            >
              <Pencil className="size-3.5" /> Rename squad
            </Button>
          </div>
        ) : null}

        <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Rename squad</DialogTitle>
              <DialogDescription>
                Choose a new name for your squad ({SQUAD_NAME_LENGTH.min} to {SQUAD_NAME_LENGTH.max}{' '}
                characters).
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor={`${id}-name`}>New squad name</Label>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {name.trim().length}/{SQUAD_NAME_LENGTH.max}
                  </span>
                </div>
                <Input
                  id={`${id}-name`}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value)
                    if (problem) setProblem(null)
                  }}
                  maxLength={SQUAD_NAME_LENGTH.max}
                  autoFocus
                  autoComplete="off"
                />
                {problem ? (
                  <p role="alert" className="text-destructive text-sm">
                    {problem}
                  </p>
                ) : null}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setRenameOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={rename.isPending || name.trim() === squad.name}
                >
                  {rename.isPending ? <Loader2 className="animate-spin" /> : null}
                  Save name
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <ConfirmDialog
          trigger={
            <Button variant="outline" className="text-destructive" disabled={leave.isPending}>
              <LogOut /> Leave squad
            </Button>
          }
          title={`Leave ${squad.name}?`}
          description={
            last
              ? "You're the last one in, so the squad closes."
              : owner
                ? 'The member who has been in longest becomes the owner. You can come back with the code while there is room.'
                : 'You can come back with the code while there is room.'
          }
          confirmLabel="Leave"
          destructive
          onConfirm={() => leave.mutate(undefined, { onSuccess: () => onUpdate() })}
        />
      </div>
    </SectionCard>
  )
}

function ActivityFeedCard({ inSquad }: { inSquad: boolean }) {
  const activity = useSquadActivity(inSquad)
  const items = activity.data ?? []

  return (
    <SectionCard icon={Send} title="Recent activity" description="Latest cheers, invites, and streak nudges">
      {activity.isLoading ? (
        <ListSkeleton rows={2} />
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">No nudges yet. Send a cheer or focus invite from the table.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {items.slice(0, 8).map((item) => {
            const meta = SQUAD_NUDGE_META[item.kind]
            const verb =
              item.kind === 'cheer'
                ? 'cheered'
                : item.kind === 'focus_invite'
                  ? 'invited to focus'
                  : 'nudged'
            return (
              <li key={item.id} className="flex items-start justify-between gap-2">
                <p className="min-w-0">
                  <span aria-hidden className="mr-1.5">
                    {meta.emoji}
                  </span>
                  {item.isFromMe ? (
                    <span className="font-medium">You</span>
                  ) : (
                    <Link
                      to={`/u/${encodeURIComponent(item.senderHandle)}`}
                      className="hover:text-primary font-medium underline-offset-4 hover:underline"
                    >
                      @{item.senderHandle}
                    </Link>
                  )}{' '}
                  <span className="text-muted-foreground">{verb}</span>{' '}
                  {item.isForMe ? (
                    <span className="font-medium">you</span>
                  ) : (
                    <Link
                      to={`/u/${encodeURIComponent(item.recipientHandle)}`}
                      className="hover:text-primary font-medium underline-offset-4 hover:underline"
                    >
                      @{item.recipientHandle}
                    </Link>
                  )}
                </p>
                <span className="text-muted-foreground shrink-0 text-xs whitespace-nowrap">
                  {formatDistanceToNow(parseISO(item.createdAt), { addSuffix: true })}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </SectionCard>
  )
}

function InSquad({
  squad,
  outgoingInvites,
  friends,
  friendHandles,
  pendingFriendHandles,
}: {
  squad: MySquad
  outgoingInvites: SquadInvitation[]
  friends: FriendEntry[]
  friendHandles: ReadonlySet<string>
  pendingFriendHandles: ReadonlySet<string>
}) {
  const board = useSquadBoard(true)
  const remove = useRemoveSquadMember()
  const sendNudge = useSendSquadNudge()
  const sendFriendRequest = useSendFriendRequest()
  const { broadcastUpdate } = useSquadChannel(squad.id)

  const [scannerOpen, setScannerOpen] = React.useState(false)
  const [scannedProfileHandle, setScannedProfileHandle] = React.useState<string | null>(null)

  const standings = board.data ?? []
  const me = rankStandings(standings).find(({ row }) => row.isMe)
  const liveCount = standings.filter((member) => member.isFocusing).length
  const forming = squad.memberCount < SQUAD_MIN
  const toGo = SQUAD_MIN - squad.memberCount

  function handleScan(parsed: ParsedInvite) {
    if (parsed.kind === 'profile') {
      setScannedProfileHandle(parsed.handle)
    } else {
      toast("You're already in a squad. Leave it first to join a different one.")
    }
  }

  return (
    <>
      <HeroCard tone="league">
        <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-muted-foreground flex items-center gap-2 text-xs font-semibold tracking-[0.14em] uppercase">
              <Users aria-hidden className="text-league size-3.5" /> Your squad
            </p>
            <h2 className="font-display mt-1 text-2xl leading-tight font-semibold break-words">{squad.name}</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {squad.memberCount} of {SQUAD_MAX} members · you&apos;re{' '}
              <span className="text-foreground font-medium">{squad.handle}</span>
              {squad.role === 'owner' ? ', the owner' : ''}
              {liveCount > 0 ? ` · ${liveCount} focusing now` : ''}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:w-72">
            <StatTile
              label="Your place"
              value={me ? ordinal(me.rank) : '—'}
              hint={standings.length > 0 ? `of ${standings.length}` : undefined}
              tone="league"
            />
            <StatTile label="Your XP this week" value={me ? me.row.weeklyXp.toLocaleString() : '—'} tone="xp" />
          </div>
        </CardContent>
      </HeroCard>

      {forming ? (
        <Card role="status" className="border-league/40 bg-card">
          <CardContent className="text-sm">
            <p className="font-medium">
              Still forming: {toGo} more {toGo === 1 ? 'member' : 'members'} to go.
            </p>
            <p className="text-muted-foreground">
              A squad is {SQUAD_MIN} to {SQUAD_MAX} people. The table already counts; send the code below to the
              friends you want to stay consistent with.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <SectionCard
            data-tour="squad-standings"
            icon={Trophy}
            title="This week"
            description="XP earned since Monday, live focus status, and quick nudges. Resets every Monday."
          >
            {board.isLoading ? (
              <ListSkeleton rows={squad.memberCount} />
            ) : board.isError ? (
              <p className="text-muted-foreground text-sm">The table could not be loaded. It will be back shortly.</p>
            ) : (
              <SquadStandings
                standings={standings}
                canRemove={squad.role === 'owner'}
                onRemove={(handle) => remove.mutate(handle, { onSuccess: () => broadcastUpdate() })}
                nudging={sendNudge.isPending}
                onNudge={(handle, kind) =>
                  sendNudge.mutate(
                    { targetHandle: handle, kind },
                    { onSuccess: () => broadcastUpdate() },
                  )
                }
                friendHandles={friendHandles}
                pendingFriendHandles={pendingFriendHandles}
                addingFriend={sendFriendRequest.isPending}
                onAddFriend={(handle) => sendFriendRequest.mutate(handle)}
              />
            )}
          </SectionCard>
          <SquadQuestsCard inSquad onQuestClaimed={broadcastUpdate} />
          <ActivityFeedCard inSquad />
        </div>
        <div className="space-y-4 lg:col-span-2">
          <InviteCard
            squad={squad}
            outgoingInvites={outgoingInvites}
            friends={friends}
            onOpenScanner={() => setScannerOpen(true)}
          />
          <ProfileShareCard
            squadName={squad.name}
            title="Your profile link & QR"
            description="Share your personal handle-only profile or QR card image."
            onOpenScanner={() => setScannerOpen(true)}
          />
          <SettingsCard squad={squad} onUpdate={broadcastUpdate} />
        </div>
      </div>

      <QrScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onScan={handleScan}
        title="Scan friend's QR code"
        description="Point your camera at a friend’s StudentOS profile QR, upload a screenshot, or paste their @handle."
      />
      <ScanInviteConfirmDialog
        handle={scannedProfileHandle}
        squadName={squad.name}
        onClose={() => setScannedProfileHandle(null)}
      />
    </>
  )
}

export function SquadPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const squad = useMySquad()
  const invitations = useSquadInvitations()
  const friendsQuery = useMyFriends()
  const week = studyWeek()

  const [scannerOpen, setScannerOpen] = React.useState(false)
  const [scannedJoinCode, setScannedJoinCode] = React.useState<string | null>(
    () => searchParams.get('join'),
  )

  const incoming = (invitations.data ?? []).filter((item) => item.direction === 'incoming')
  const outgoing = (invitations.data ?? []).filter((item) => item.direction === 'outgoing')
  const { acceptedFriends, incomingFriends, friendHandles, pendingFriendHandles } = React.useMemo(() => {
    const entries = friendsQuery.data ?? []
    const accepted = entries.filter((entry) => entry.relationship === 'friend')
    const incomingList = entries.filter((entry) => entry.relationship === 'incoming')
    return {
      acceptedFriends: accepted,
      incomingFriends: incomingList,
      friendHandles: new Set(accepted.map((entry) => entry.handle.toLowerCase())),
      pendingFriendHandles: new Set(
        entries
          .filter((entry) => entry.relationship === 'incoming' || entry.relationship === 'outgoing')
          .map((entry) => entry.handle.toLowerCase()),
      ),
    }
  }, [friendsQuery.data])

  function handleOutsideScan(parsed: ParsedInvite) {
    if (parsed.kind === 'squad_code') {
      setScannedJoinCode(parsed.code)
      toast.success('Squad code scanned! Choose your handle to join.')
    } else {
      navigate(`/u/${encodeURIComponent(parsed.handle)}`)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Week of ${format(week.start, 'd MMMM')}`}
        title="Squad"
        description={`${SQUAD_MIN} to ${SQUAD_MAX} people, handle-only weekly XP, live co-focus, and quick nudges.`}
      />

      <IncomingFriendRequestsCard requests={incomingFriends} />

      {squad.isLoading ? (
        <CardSkeleton lines={4} />
      ) : squad.isError ? (
        <p className="text-muted-foreground text-sm">Your squad could not be loaded. It will be back shortly.</p>
      ) : squad.data ? (
        <InSquad
          squad={squad.data}
          outgoingInvites={outgoing}
          friends={acceptedFriends}
          friendHandles={friendHandles}
          pendingFriendHandles={pendingFriendHandles}
        />
      ) : (
        <div className="space-y-4">
          <IncomingInvitesCard invitations={incoming} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <StartSquadForm />
            <JoinSquadForm
              prefillCode={scannedJoinCode}
              onOpenScanner={() => setScannerOpen(true)}
            />
          </div>
          <ProfileShareCard onOpenScanner={() => setScannerOpen(true)} />
          <QrScannerDialog
            open={scannerOpen}
            onOpenChange={setScannerOpen}
            onScan={handleOutsideScan}
          />
        </div>
      )}

      <PrivacyNote />
    </div>
  )
}
