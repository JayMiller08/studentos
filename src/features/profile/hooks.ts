import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { useSyncBadges } from '@/hooks/use-award-xp'
import { PROFILE_KUDOS_META } from '@/lib/profile-social'
import { queryKeys } from '@/lib/query-keys'
import { squadService } from '@/services/squad-service'
import type { Profile, ProfileKudosKind } from '@/types/models'

export function useSendProfileKudos(handle: string) {
  const { user } = useAuth()
  const syncBadges = useSyncBadges()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (kind: ProfileKudosKind) => squadService.sendKudos(user!.id, handle, kind),
    onSuccess: (_result, kind) => {
      const meta = PROFILE_KUDOS_META[kind]
      toast.success(`${meta.emoji} Sent ${meta.shortLabel.toLowerCase()} to @${handle}`)
      void syncBadges(['social'])
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.publicProfile(handle) })
    },
  })
}

export function useUpdateSocialProfile() {
  const { profile, updateProfile } = useAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (patch: Partial<Profile>) => updateProfile(patch),
    onSuccess: async () => {
      if (profile?.handle) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.publicProfile(profile.handle) })
      }
      toast.success('Profile updated')
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Could not save profile changes.')
    },
  })
}
