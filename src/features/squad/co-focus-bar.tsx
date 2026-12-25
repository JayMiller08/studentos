import { Send, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useMySquad, useSendSquadNudge, useSquadBoard } from '@/features/squad/hooks'
import { useSquadChannel } from '@/features/squad/use-squad-presence'

/**
 * Live co-focus strip shown on the Focus page when the user belongs to a squad.
 * Displays active handles focusing right now + one-tap focus invite to an idle mate.
 */
export function CoFocusBar({ onInviteSent }: { onInviteSent?: () => void }) {
  const squad = useMySquad()
  const board = useSquadBoard(Boolean(squad.data), { poll: true })
  const sendNudge = useSendSquadNudge()
  const { broadcastUpdate } = useSquadChannel(squad.data?.id)

  if (!squad.data) return null

  const teammates = (board.data ?? []).filter((member) => !member.isMe)
  const focusing = teammates.filter((member) => member.isFocusing)
  const idle = teammates.filter((member) => !member.isFocusing)

  function inviteMate(handle: string) {
    sendNudge.mutate(
      { targetHandle: handle, kind: 'focus_invite' },
      {
        onSuccess: () => {
          broadcastUpdate()
          onInviteSent?.()
        },
      },
    )
  }

  return (
    <Card className="border-league/30 bg-league/5">
      <CardContent className="flex flex-wrap items-center gap-3 py-3">
        <span className="text-league inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.12em] uppercase">
          <Users aria-hidden className="size-3.5" />
          {squad.data.name}
        </span>

        {focusing.length > 0 ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
            {focusing.map((mate) => (
              <Badge key={mate.handle} variant="secondary" className="gap-1.5 font-normal">
                <span aria-hidden className="bg-success size-2 animate-pulse rounded-full" />
                <Link
                  to={`/u/${encodeURIComponent(mate.handle)}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  @{mate.handle}
                </Link>
                <span className="text-muted-foreground text-xs">
                  {mate.focusMode === 'deep_work' ? 'Deep work' : 'Pomodoro'}
                </span>
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground flex-1 text-sm">
            No one else in your squad is focusing right now.
          </p>
        )}

        <div className="flex shrink-0 items-center gap-2">
          {idle.length === 1 ? (
            <Button
              size="sm"
              variant="outline"
              disabled={sendNudge.isPending}
              onClick={() => inviteMate(idle[0]!.handle)}
            >
              <Send className="size-3.5" /> Invite @{idle[0]!.handle}
            </Button>
          ) : idle.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" disabled={sendNudge.isPending}>
                  <Send className="size-3.5" /> Invite to focus
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {idle.map((mate) => (
                  <DropdownMenuItem key={mate.handle} onSelect={() => inviteMate(mate.handle)}>
                    @{mate.handle}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <Button asChild size="sm" variant="ghost">
            <Link to="/app/squad">Squad</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
