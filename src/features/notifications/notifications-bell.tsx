import { formatDistanceToNow, parseISO } from 'date-fns'
import { Bell, Check, CheckCheck, Flame, Info, Repeat, Timer, Trophy, UserPlus, Users, X } from 'lucide-react'
import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/app/providers/auth-provider'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useMyFriends, useRespondFriendRequest } from '@/features/friends/hooks'
import {
  sanitizeNotificationActionUrl,
  useNotificationActions,
  useNotifications,
} from '@/features/notifications/hooks'
import { useRespondSquadInvite, useSquadInvitations } from '@/features/squad/hooks'
import { cn } from '@/lib/utils'
import type { NotificationKind } from '@/types/models'

const KIND_ICON: Record<NotificationKind, typeof Bell> = {
  habit: Repeat,
  study: Timer,
  streak: Flame,
  squad: Users,
  achievement: Trophy,
  system: Info,
  // Legacy kinds still readable from existing rows during Stage 1.
  assignment_due: Info,
  exam: Info,
  budget: Info,
}

export function NotificationsBell() {
  const { profile } = useAuth()
  const { data: notifications = [] } = useNotifications()
  const { data: friendEntries = [] } = useMyFriends()
  const { data: squadInvites = [] } = useSquadInvitations()
  const { markRead, markAllRead, remove } = useNotificationActions()
  const respondFriend = useRespondFriendRequest()
  const respondSquadInvite = useRespondSquadInvite()
  const navigate = useNavigate()
  const [open, setOpen] = React.useState(false)

  const incomingFriends = friendEntries.filter((entry) => entry.relationship === 'incoming')
  const incomingSquads = squadInvites.filter((inv) => inv.direction === 'incoming')
  const pendingRequestsCount = incomingFriends.length + incomingSquads.length
  const unreadCount = notifications.filter((n) => n.read_at === null).length
  const badgeCount = Math.max(unreadCount, pendingRequestsCount)

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={
            badgeCount > 0 ? `Notifications, ${badgeCount} unread` : 'Notifications'
          }
        >
          <Bell />
          {badgeCount > 0 ? (
            <span
              aria-hidden
              className="bg-destructive text-destructive-foreground absolute top-1 right-1 flex size-4 items-center justify-center rounded-full text-[9px] font-bold"
            >
              {badgeCount > 9 ? '9+' : badgeCount}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-semibold">Notifications</p>
          {unreadCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => markAllRead.mutate()}
            >
              <CheckCheck className="size-3.5" /> Mark all read
            </Button>
          ) : null}
        </div>
        <ScrollArea className="max-h-96">
          {pendingRequestsCount > 0 ? (
            <div className="bg-primary/5 border-b p-2.5">
              <p className="text-muted-foreground mb-2 px-1 text-[11px] font-semibold tracking-wider uppercase">
                Pending requests ({pendingRequestsCount})
              </p>
              <ul className="space-y-2">
                {incomingFriends.map((req) => (
                  <li
                    key={`friend-${req.friendshipId}`}
                    className="bg-card space-y-2 rounded-lg border p-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <span className="bg-primary/10 text-primary mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full">
                        <UserPlus aria-hidden className="size-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">
                          @{req.handle} sent a friend request
                        </p>
                        <p className="text-muted-foreground text-[11px]">
                          Lvl {req.level}
                          {req.streak > 0 ? ` · ${req.streak}d streak` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 flex-1 text-xs"
                        disabled={respondFriend.isPending}
                        onClick={() =>
                          respondFriend.mutate({ friendshipId: req.friendshipId, action: 'accept' })
                        }
                      >
                        <Check className="size-3.5" /> Accept
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 flex-1 text-xs"
                        disabled={respondFriend.isPending}
                        onClick={() =>
                          respondFriend.mutate({ friendshipId: req.friendshipId, action: 'decline' })
                        }
                      >
                        <X className="size-3.5" /> Decline
                      </Button>
                    </div>
                  </li>
                ))}

                {incomingSquads.map((inv) => (
                  <li
                    key={`squad-${inv.id}`}
                    className="bg-card space-y-2 rounded-lg border p-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <span className="bg-league/15 text-league mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full">
                        <Users aria-hidden className="size-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">
                          @{inv.inviterHandle} invited you to {inv.squadName}
                        </p>
                        <p className="text-muted-foreground text-[11px]">
                          {inv.isFull ? 'Squad is currently full' : 'Accept to join & become friends'}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 flex-1 text-xs"
                        disabled={respondSquadInvite.isPending || inv.isFull}
                        onClick={() => {
                          if (!profile?.handle) {
                            setOpen(false)
                            navigate('/app/squad')
                            return
                          }
                          respondSquadInvite.mutate(
                            { inviteId: inv.id, action: 'accept', handle: profile.handle },
                            {
                              onSuccess: () => {
                                setOpen(false)
                                navigate('/app/squad')
                              },
                            },
                          )
                        }}
                      >
                        <Check className="size-3.5" /> Accept
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 flex-1 text-xs"
                        disabled={respondSquadInvite.isPending}
                        onClick={() =>
                          respondSquadInvite.mutate({ inviteId: inv.id, action: 'decline' })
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

          {notifications.length === 0 && pendingRequestsCount === 0 ? (
            <p className="text-muted-foreground px-3 py-8 text-center text-sm">
              You&apos;re all caught up 🎉
            </p>
          ) : notifications.length > 0 ? (
            <ul>
              {notifications.slice(0, 20).map((notification) => {
                const Icon = KIND_ICON[notification.kind] ?? Info
                const unread = notification.read_at === null
                const targetUrl = sanitizeNotificationActionUrl(notification.action_url)
                return (
                  <li key={notification.id} className="group relative border-b last:border-b-0">
                    <button
                      type="button"
                      className={cn(
                        'hover:bg-accent flex w-full items-start gap-2.5 py-2.5 pr-9 pl-3 text-left transition-colors',
                        unread && 'bg-primary/4',
                      )}
                      onClick={() => {
                        if (unread) markRead.mutate(notification.id)
                        setOpen(false)
                        if (targetUrl) navigate(targetUrl)
                      }}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full',
                          unread ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                        )}
                      >
                        <Icon aria-hidden className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn('block truncate text-sm', unread && 'font-medium')}>
                          {notification.title}
                        </span>
                        {notification.body ? (
                          <span className="text-muted-foreground block truncate text-xs">
                            {notification.body}
                          </span>
                        ) : null}
                        <span className="text-muted-foreground/70 block text-[10px]">
                          {formatDistanceToNow(parseISO(notification.created_at), { addSuffix: true })}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss notification"
                      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/60 absolute top-2 right-2 rounded p-1 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                      onClick={() => remove.mutate(notification.id)}
                    >
                      <X className="size-3.5" />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : null}
        </ScrollArea>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
