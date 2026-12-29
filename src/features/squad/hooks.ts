import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { useSyncBadges } from '@/hooks/use-award-xp'
import { queryKeys } from '@/lib/query-keys'
import { SQUAD_NUDGE_META, type SquadNudgeKind } from '@/lib/squads'
import { profileService } from '@/services/profile-service'
import { squadService } from '@/services/squad-service'

/** Fallback poll interval when viewing Squad directly alongside Realtime Broadcast. */
export const SQUAD_REFRESH_MS = 60_000

export function useMySquad() {
  const { user } = useAuth()
  const userId = user?.id
  return useQuery({
    queryKey: queryKeys.mySquad(userId ?? ''),
    queryFn: () => squadService.mine(userId!),
    enabled: Boolean(userId),
  })
}

export function useSquadBoard(inSquad: boolean, options?: { poll?: boolean }) {
  const { user } = useAuth()
  const userId = user?.id
  const poll = options?.poll ?? true
  return useQuery({
    queryKey: queryKeys.squadBoard(userId ?? ''),
    queryFn: () => squadService.board(userId!),
    enabled: Boolean(userId) && inSquad,
    refetchInterval: poll ? SQUAD_REFRESH_MS : false,
  })
}

export function useSquadActivity(inSquad: boolean) {
  const { user } = useAuth()
  const userId = user?.id
  return useQuery({
    queryKey: queryKeys.squadActivity(userId ?? ''),
    queryFn: () => squadService.activityFeed(userId!),
    enabled: Boolean(userId) && inSquad,
  })
}

export function useSquadQuests(inSquad: boolean) {
  const { user } = useAuth()
  const userId = user?.id
  return useQuery({
    queryKey: queryKeys.squadQuests(userId ?? ''),
    queryFn: () => squadService.quests(userId!),
    enabled: Boolean(userId) && inSquad,
  })
}

export function useClaimSquadQuest() {
  const { refreshProfile } = useAuth()
  const syncBadges = useSyncBadges()
  return useSquadMutation(
    (userId, questId: string) => squadService.claimQuest(userId, questId),
    (result) => {
      if (result.claimed && result.awarded > 0) {
        toast.success(`+${result.awarded} XP claimed from Squad Quests!`)
        void refreshProfile()
        void syncBadges(['social'])
      }
    },
  )
}

/**
 * Shared mutation helper. Errors flow to the global `MutationCache.onError`
 * handler in `query-client.ts`, which translates database errors via
 * `friendlyDbErrorMessage()` into a single plain-language toast.
 */
function useSquadMutation<Args, Result>(
  run: (userId: string, args: Args) => Promise<Result>,
  done?: (result: Result, args: Args) => void,
) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: Args) => run(user!.id, args),
    onSuccess: (result, args) => done?.(result, args),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.squad(user!.id) }),
  })
}

export function useCreateSquad() {
  const { refreshProfile } = useAuth()
  const syncBadges = useSyncBadges()
  return useSquadMutation(
    (userId, { name, handle }: { name: string; handle: string }) => squadService.create(userId, name, handle),
    () => {
      toast.success('Squad started. Share the code with friends to start racing.')
      void refreshProfile()
      void syncBadges(['social'])
    },
  )
}

export function useJoinSquad() {
  const { refreshProfile } = useAuth()
  const syncBadges = useSyncBadges()
  return useSquadMutation(
    (userId, { code, handle }: { code: string; handle: string }) => squadService.join(userId, code, handle),
    (joined) => {
      toast.success(`You're in ${joined.name}.`)
      void refreshProfile()
      void syncBadges(['social'])
    },
  )
}

export function useLeaveSquad() {
  return useSquadMutation(
    (userId, _: void) => squadService.leave(userId),
    () => toast('You left the squad.'),
  )
}

export function useRemoveSquadMember() {
  return useSquadMutation(
    (userId, handle: string) => squadService.remove(userId, handle),
    () => toast('Removed from the squad.'),
  )
}

export function useRenameSquad() {
  return useSquadMutation((userId, name: string) => squadService.rename(userId, name))
}

export function useNewSquadCode() {
  return useSquadMutation(
    (userId, _: void) => squadService.newCode(userId),
    () => toast.success('New code made. The old one no longer works.'),
  )
}

export function useSendSquadNudge() {
  const syncBadges = useSyncBadges()
  return useSquadMutation(
    (userId, { targetHandle, kind }: { targetHandle: string; kind: SquadNudgeKind }) =>
      squadService.sendNudge(userId, targetHandle, kind),
    (_result, { targetHandle, kind }) => {
      const meta = SQUAD_NUDGE_META[kind]
      toast.success(`${meta.emoji} Sent to @${targetHandle}`)
      void syncBadges(['social'])
    },
  )
}

export function useSquadInvitations() {
  const { user } = useAuth()
  const userId = user?.id
  return useQuery({
    queryKey: queryKeys.squadInvitations(userId ?? ''),
    queryFn: () => squadService.invitations(userId!),
    enabled: Boolean(userId),
  })
}

export function usePublicProfile(handle: string | undefined | null) {
  const { user } = useAuth()
  const clean = handle?.trim() ?? ''
  return useQuery({
    queryKey: queryKeys.publicProfile(clean),
    queryFn: () => squadService.publicProfile(clean, user?.id ?? null),
    enabled: clean.length >= 3,
  })
}

export function useSquadInvitePreview(code: string | undefined | null, by?: string | null) {
  const clean = code?.trim() ?? ''
  return useQuery({
    queryKey: queryKeys.squadInvitePreview(clean, by),
    queryFn: () => squadService.previewInvite(clean, by),
    enabled: clean.length >= 8,
  })
}

export function useSendSquadInvite() {
  return useSquadMutation(
    (userId, targetHandle: string) => squadService.sendInvite(userId, targetHandle),
    (_result, targetHandle) => toast.success(`Invite sent to @${targetHandle.replace(/^@/, '').trim()}.`),
  )
}

export function useRespondSquadInvite() {
  const { user, refreshProfile } = useAuth()
  const queryClient = useQueryClient()
  const syncBadges = useSyncBadges()
  return useSquadMutation(
    (userId, args: { inviteId: string; action: 'accept' | 'decline'; handle?: string }) =>
      squadService.respondInvite(userId, args.inviteId, args.action, args.handle),
    (joined, { action }) => {
      if (action === 'accept' && joined) {
        toast.success(`You're in ${joined.name}.`)
        void refreshProfile()
        void syncBadges(['social'])
        if (user) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.friends(user.id) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(user.id) })
        }
      } else {
        toast('Invitation declined.')
      }
    },
  )
}

export function useCancelSquadInvite() {
  return useSquadMutation(
    (userId, inviteId: string) => squadService.cancelInvite(userId, inviteId),
    () => toast('Invitation cancelled.'),
  )
}

export function useSetProfileHandle() {
  const { user, retryProfile } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (handle: string) => profileService.setHandle(user!.id, handle),
    onSuccess: async (saved) => {
      await retryProfile()
      await queryClient.invalidateQueries({ queryKey: queryKeys.squad(user!.id) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.publicProfile(saved) })
      toast.success(`Your handle is now @${saved}.`)
    },
  })
}
