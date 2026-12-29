import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { queryKeys } from '@/lib/query-keys'
import { friendsService } from '@/services/friends-service'

export function useMyFriends(enabled = true) {
  const { user } = useAuth()
  const userId = user?.id
  return useQuery({
    queryKey: queryKeys.friends(userId ?? ''),
    queryFn: () => friendsService.list(userId!),
    enabled: Boolean(userId) && enabled,
  })
}

export function useFriendStatus(targetHandle: string | undefined | null, enabled = true) {
  const { user } = useAuth()
  const userId = user?.id
  const clean = targetHandle?.trim() ?? ''
  return useQuery({
    queryKey: queryKeys.friendStatus(userId ?? '', clean),
    queryFn: () => friendsService.statusWith(userId!, clean),
    enabled: Boolean(userId) && clean.length >= 3 && enabled,
  })
}

function useFriendMutation<Args, Result>(
  run: (userId: string, args: Args) => Promise<Result>,
  done?: (result: Result, args: Args) => void,
) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: Args) => run(user!.id, args),
    onSuccess: (result, args) => done?.(result, args),
    onSettled: () => {
      if (!user) return
      void queryClient.invalidateQueries({ queryKey: queryKeys.friends(user.id) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(user.id) })
    },
  })
}

export function useSendFriendRequest() {
  return useFriendMutation(
    (userId, targetHandle: string) => friendsService.sendRequest(userId, targetHandle),
    (result, targetHandle) => {
      const clean = targetHandle.replace(/^@/, '').trim()
      if (result.status === 'accepted') {
        toast.success(`You and @${clean} are now friends!`)
      } else {
        toast.success(`Friend request sent to @${clean}.`)
      }
    },
  )
}

export function useRespondFriendRequest() {
  return useFriendMutation(
    (userId, args: { friendshipId: string; action: 'accept' | 'decline' }) =>
      friendsService.respondRequest(userId, args.friendshipId, args.action),
    (result) => {
      if (result.status === 'accepted') {
        toast.success(`You and @${result.friendHandle} are now friends!`)
      } else {
        toast('Friend request declined.')
      }
    },
  )
}

export function useCancelFriendRequest() {
  return useFriendMutation(
    (userId, friendshipId: string) => friendsService.cancelRequest(userId, friendshipId),
    () => toast('Friend request cancelled.'),
  )
}

export function useRemoveFriend() {
  return useFriendMutation(
    (userId, friendshipId: string) => friendsService.removeFriend(userId, friendshipId),
    () => toast('Removed from friends.'),
  )
}
