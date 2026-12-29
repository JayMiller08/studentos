import { Crown, Flame, Send, UserMinus, UserPlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ConfirmDialog } from '@/features/squad/confirm-dialog'
import { rankStandings, SQUAD_NUDGE_META, type SquadNudgeKind } from '@/lib/squads'
import { cn } from '@/lib/utils'
import type { SquadStanding } from '@/services/squad-service'

export interface SquadStandingsProps {
  standings: SquadStanding[]
  canRemove?: boolean
  onRemove?: (handle: string) => void
  onNudge?: (handle: string, kind: SquadNudgeKind) => void
  nudging?: boolean
  friendHandles?: ReadonlySet<string>
  pendingFriendHandles?: ReadonlySet<string>
  onAddFriend?: (handle: string) => void
  addingFriend?: boolean
}

const NUDGE_ORDER: SquadNudgeKind[] = ['cheer', 'focus_invite', 'streak_nudge']

/**
 * Weekly squad table: place, handle, live focus status, XP since Monday, streak,
 * and quick preset nudges. Only handles and server-computed stats are shown.
 */
export function SquadStandings({
  standings,
  canRemove = false,
  onRemove,
  onNudge,
  nudging = false,
  friendHandles,
  pendingFriendHandles,
  onAddFriend,
  addingFriend = false,
}: SquadStandingsProps) {
  const ranked = rankStandings(standings)
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-12">Place</TableHead>
          <TableHead>Member</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">XP this week</TableHead>
          <TableHead className="text-right">Streak</TableHead>
          <TableHead className="w-20 text-right">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ranked.map(({ row, rank }) => (
          <TableRow
            key={row.handle}
            aria-current={row.isMe ? 'true' : undefined}
            className={cn(row.isMe && 'bg-league/8 hover:bg-league/10')}
          >
            <TableCell className="font-semibold tabular-nums">{rank}</TableCell>
            <TableCell>
              <span className="inline-flex items-center gap-1.5">
                <Link
                  to={`/u/${encodeURIComponent(row.handle)}`}
                  className="hover:text-primary font-medium underline-offset-4 hover:underline"
                >
                  {row.handle}
                </Link>
                {row.role === 'owner' ? (
                  <Crown role="img" aria-label="Owner" className="text-league size-3.5 shrink-0" />
                ) : null}
                {row.isMe ? (
                  <Badge variant="muted" className="ml-0.5">
                    You
                  </Badge>
                ) : null}
              </span>
            </TableCell>
            <TableCell>
              {row.isFocusing ? (
                <span className="text-success inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
                  <span aria-hidden className="bg-success size-2 animate-pulse rounded-full" />
                  {row.focusMode === 'deep_work' ? 'Deep work' : 'Pomodoro'}
                </span>
              ) : (
                <span className="text-muted-foreground text-xs">Idle</span>
              )}
            </TableCell>
            <TableCell className="text-xp text-right font-semibold tabular-nums">
              {row.weeklyXp.toLocaleString()}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {row.streak > 0 ? (
                <span className="inline-flex items-center justify-end gap-1">
                  <Flame aria-hidden className="text-streak size-3.5" />
                  {row.streak}
                  <span className="sr-only"> day{row.streak === 1 ? '' : 's'}</span>
                </span>
              ) : (
                <span className="text-muted-foreground">
                  <span aria-hidden>—</span>
                  <span className="sr-only">No streak</span>
                </span>
              )}
            </TableCell>
            <TableCell className="text-right">
              <div className="inline-flex items-center justify-end gap-1">
                {!row.isMe &&
                onAddFriend &&
                !friendHandles?.has(row.handle.toLowerCase()) &&
                !pendingFriendHandles?.has(row.handle.toLowerCase()) ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={addingFriend}
                    aria-label={`Add ${row.handle} as friend`}
                    title={`Add @${row.handle} as friend`}
                    onClick={() => onAddFriend(row.handle)}
                  >
                    <UserPlus className="size-3.5" />
                  </Button>
                ) : null}
                {!row.isMe && onNudge ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={nudging}
                        aria-label={`Nudge ${row.handle}`}
                      >
                        <Send className="size-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {NUDGE_ORDER.map((kind) => (
                        <DropdownMenuItem key={kind} onSelect={() => onNudge(row.handle, kind)}>
                          <span aria-hidden>{SQUAD_NUDGE_META[kind].emoji}</span>
                          {SQUAD_NUDGE_META[kind].label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
                {canRemove && !row.isMe ? (
                  <ConfirmDialog
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${row.handle} from the squad`}>
                        <UserMinus />
                      </Button>
                    }
                    title={`Remove ${row.handle}?`}
                    description="They leave the squad straight away. The code still lets them back in, so make a new one if they should stay out."
                    confirmLabel="Remove"
                    destructive
                    onConfirm={() => onRemove?.(row.handle)}
                  />
                ) : null}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
