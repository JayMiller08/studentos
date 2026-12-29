import {
  Check,
  Flame,
  Loader2,
  Lock,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import * as React from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ListSkeleton } from '@/components/ui/page-skeleton'
import { SectionCard } from '@/components/ui/section-card'
import {
  useCancelFriendRequest,
  useMyFriends,
  useRemoveFriend,
  useRespondFriendRequest,
  useSendFriendRequest,
} from '@/features/friends/hooks'
import { ProfileAvatar } from '@/features/profile/profile-avatar'
import { ConfirmDialog } from '@/features/squad/confirm-dialog'
import { useMySquad, useSendSquadInvite, useSquadInvitations } from '@/features/squad/hooks'
import { parseScannedInvite } from '@/lib/squad-invites'
import { handleProblem, SQUAD_MAX } from '@/lib/squads'

export interface ProfileFriendsCardProps {
  hasHandle: boolean
  className?: string
}

/**
 * Private Friends section shown exclusively to the signed-in profile owner on
 * `/app/profile`. Never rendered on other users' profiles or in visitor preview.
 */
export function ProfileFriendsCard({ hasHandle, className }: ProfileFriendsCardProps) {
  const friendsQuery = useMyFriends(true)
  const mySquad = useMySquad()
  const invitations = useSquadInvitations()
  const sendRequest = useSendFriendRequest()
  const respondRequest = useRespondFriendRequest()
  const cancelRequest = useCancelFriendRequest()
  const removeFriend = useRemoveFriend()
  const sendSquadInvite = useSendSquadInvite()

  const inputId = React.useId()
  const [draft, setDraft] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)

  const entries = friendsQuery.data ?? []
  const incoming = entries.filter((entry) => entry.relationship === 'incoming')
  const friends = entries.filter((entry) => entry.relationship === 'friend')
  const outgoing = entries.filter((entry) => entry.relationship === 'outgoing')

  const pendingSquadHandles = React.useMemo(
    () =>
      new Set(
        (invitations.data ?? [])
          .filter((inv) => inv.direction === 'outgoing')
          .map((inv) => inv.inviteeHandle.toLowerCase()),
      ),
    [invitations.data],
  )

  const canInviteToSquad = Boolean(mySquad.data && mySquad.data.memberCount < SQUAD_MAX)

  function submitAddFriend(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    if (!hasHandle) {
      setError('Claim a @handle first before adding friends.')
      return
    }
    const raw = draft.trim()
    const parsed = parseScannedInvite(raw)
    const targetHandle = parsed?.kind === 'profile' ? parsed.handle : raw.replace(/^@/, '').trim()
    const problem = handleProblem(targetHandle)
    if (problem) {
      setError('Enter a valid @handle or paste a friend’s profile link.')
      return
    }
    sendRequest.mutate(targetHandle, {
      onSuccess: () => setDraft(''),
      onError: (err) => setError(err instanceof Error ? err.message : 'Could not send friend request.'),
    })
  }

  const descriptionParts = [
    `${friends.length} ${friends.length === 1 ? 'friend' : 'friends'}`,
    ...(incoming.length > 0
      ? [`${incoming.length} pending ${incoming.length === 1 ? 'request' : 'requests'}`]
      : []),
  ]

  return (
    <SectionCard
      id="friends"
      icon={Users}
      title="Friends"
      description={descriptionParts.join(' · ')}
      action={
        <Badge variant="muted" className="gap-1 font-normal">
          <Lock aria-hidden className="size-3" />
          Only you
        </Badge>
      }
      className={className}
    >
      <div className="space-y-4">
        {/* Incoming friend requests */}
        {incoming.length > 0 ? (
          <div className="bg-primary/6 border-primary/25 space-y-2.5 rounded-xl border p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold tracking-wide uppercase">
                Friend requests ({incoming.length})
              </p>
            </div>
            <ul className="space-y-2">
              {incoming.map((req) => (
                <li
                  key={req.friendshipId}
                  className="bg-card flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5"
                >
                  <Link
                    to={`/u/${encodeURIComponent(req.handle)}`}
                    className="flex min-w-0 flex-1 items-center gap-2.5"
                  >
                    <ProfileAvatar
                      handle={req.handle}
                      avatarUrl={req.avatarUrl}
                      avatarPreset={req.avatarPreset}
                      size="sm"
                      isFocusing={req.isFocusing}
                      streak={req.streak}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">@{req.handle}</p>
                      <p className="text-muted-foreground text-xs">
                        Lvl {req.level}
                        {req.streak > 0 ? ` · ${req.streak}d streak` : ''}
                      </p>
                    </div>
                  </Link>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 px-2.5 text-xs"
                      disabled={respondRequest.isPending}
                      onClick={() =>
                        respondRequest.mutate({ friendshipId: req.friendshipId, action: 'accept' })
                      }
                    >
                      <Check className="size-3.5" /> Accept
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-xs"
                      aria-label={`Decline friend request from @${req.handle}`}
                      disabled={respondRequest.isPending}
                      onClick={() =>
                        respondRequest.mutate({ friendshipId: req.friendshipId, action: 'decline' })
                      }
                    >
                      <X className="size-3.5" /> Decline
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Add friend form */}
        <form onSubmit={submitAddFriend} noValidate className="space-y-1.5">
          <Label htmlFor={inputId} className="text-xs">
            Add a friend by @handle
          </Label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value)
                if (error) setError(null)
              }}
              placeholder={hasHandle ? '@zola_dev or /u/zola_dev' : 'Claim a @handle first'}
              autoComplete="off"
              spellCheck={false}
              disabled={!hasHandle || sendRequest.isPending}
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={!hasHandle || sendRequest.isPending}
            >
              {sendRequest.isPending ? <Loader2 className="animate-spin" /> : <UserPlus />}
              Add
            </Button>
          </div>
          {error ? (
            <p role="alert" className="text-destructive text-xs">
              {error}
            </p>
          ) : null}
        </form>

        {/* Accepted friends list */}
        {friendsQuery.isLoading ? (
          <ListSkeleton rows={2} />
        ) : friends.length === 0 ? (
          <p className="text-muted-foreground rounded-lg border border-dashed px-3 py-4 text-center text-xs">
            No friends yet. Add classmates by @handle or invite them to your squad.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {friends.map((friend) => {
              const alreadyInvited = pendingSquadHandles.has(friend.handle.toLowerCase())
              const showSquadInvite = canInviteToSquad && !friend.inSquad
              return (
                <li
                  key={friend.friendshipId}
                  className="hover:bg-accent/60 flex items-center gap-2 rounded-lg p-1.5 transition-colors"
                >
                  <Link
                    to={`/u/${encodeURIComponent(friend.handle)}`}
                    className="flex min-w-0 flex-1 items-center gap-2.5"
                  >
                    <ProfileAvatar
                      handle={friend.handle}
                      avatarUrl={friend.avatarUrl}
                      avatarPreset={friend.avatarPreset}
                      size="sm"
                      isFocusing={friend.isFocusing}
                      streak={friend.streak}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">@{friend.handle}</p>
                      <p className="text-muted-foreground flex items-center gap-1.5 truncate text-xs">
                        {friend.isFocusing ? (
                          <span className="text-success font-medium">
                            {friend.focusMode === 'deep_work' ? 'Deep work' : 'Pomodoro'}
                          </span>
                        ) : (
                          <span>Lvl {friend.level}</span>
                        )}
                        {friend.streak > 0 ? (
                          <span className="text-streak inline-flex items-center gap-0.5 font-semibold tabular-nums">
                            <Flame aria-hidden className="size-3" />
                            {friend.streak}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </Link>

                  <div className="flex shrink-0 items-center gap-1">
                    {showSquadInvite ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        disabled={alreadyInvited || sendSquadInvite.isPending}
                        onClick={() => sendSquadInvite.mutate(friend.handle)}
                      >
                        {alreadyInvited ? 'Invited' : 'Invite'}
                      </Button>
                    ) : null}
                    <ConfirmDialog
                      trigger={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove @${friend.handle} from friends`}
                          disabled={removeFriend.isPending}
                        >
                          <UserMinus className="size-3.5" />
                        </Button>
                      }
                      title={`Remove @${friend.handle}?`}
                      description="They will be removed from your friends list. You can always send a new friend request later."
                      confirmLabel="Remove friend"
                      destructive
                      onConfirm={() => removeFriend.mutate(friend.friendshipId)}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {/* Pending outgoing friend requests */}
        {outgoing.length > 0 ? (
          <div className="space-y-2 border-t pt-3">
            <p className="text-muted-foreground text-xs font-medium">Sent requests</p>
            <ul className="space-y-1.5">
              {outgoing.map((req) => (
                <li key={req.friendshipId} className="flex items-center justify-between gap-2 text-xs">
                  <Link
                    to={`/u/${encodeURIComponent(req.handle)}`}
                    className="hover:text-primary truncate font-medium underline-offset-4 hover:underline"
                  >
                    @{req.handle}
                  </Link>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    disabled={cancelRequest.isPending}
                    onClick={() => cancelRequest.mutate(req.friendshipId)}
                  >
                    Cancel
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
          <Lock aria-hidden className="size-3 shrink-0" />
          Private section — other students and visitors can never see your friends list.
        </p>
      </div>
    </SectionCard>
  )
}
