import { useQueryClient } from '@tanstack/react-query'
import * as React from 'react'
import { authService, type AuthUser } from '@/services/auth-service'
import { profileService } from '@/services/profile-service'
import { clearPushPromptSession, pushService } from '@/services/push-service'
import type { Profile } from '@/types/models'

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated'

interface AuthContextValue {
  status: AuthStatus
  user: AuthUser | null
  profile: Profile | null
  profileError: string | null
  isDemo: boolean
  signIn: (email: string, password: string, remember: boolean) => Promise<void>
  signUp: (email: string, password: string, fullName: string) => Promise<{ needsVerification: boolean }>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
  retryProfile: () => Promise<void>
  updateProfile: (patch: Partial<Profile>) => Promise<void>
}

const AuthContext = React.createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = React.useState<AuthStatus>('loading')
  const [user, setUser] = React.useState<AuthUser | null>(null)
  const [profile, setProfile] = React.useState<Profile | null>(null)
  const [profileError, setProfileError] = React.useState<string | null>(null)

  const userRef = React.useRef<AuthUser | null>(null)
  const loadSeqRef = React.useRef(0)

  const loadForUser = React.useCallback(async (nextUser: AuthUser | null) => {
    const seq = ++loadSeqRef.current
    userRef.current = nextUser

    if (!nextUser) {
      setUser(null)
      setProfile(null)
      setProfileError(null)
      setStatus('unauthenticated')
      return
    }

    setUser(nextUser)
    setProfileError(null)
    try {
      const nextProfile = await profileService.ensure(nextUser)
      if (seq !== loadSeqRef.current) return
      setProfile(nextProfile)
      setProfileError(null)
    } catch (error) {
      if (seq !== loadSeqRef.current) return
      console.error('[auth] failed to load profile', error)
      setProfile(null)
      setProfileError(
        error instanceof Error ? error.message : 'Unable to load your profile right now.',
      )
    }
    setStatus('authenticated')
  }, [])

  React.useEffect(() => {
    let cancelled = false

    void authService.getUser().then((initialUser) => {
      if (!cancelled) void loadForUser(initialUser)
    })

    const unsubscribe = authService.onAuthStateChange((nextUser) => {
      const prev = userRef.current
      if (prev?.id === nextUser?.id && prev?.emailConfirmed === nextUser?.emailConfirmed) {
        return
      }
      // Side effect runs outside any React state updater to stay StrictMode-safe.
      void loadForUser(nextUser)
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [loadForUser])

  const signIn = React.useCallback(
    async (email: string, password: string, remember: boolean) => {
      await authService.signIn(email, password, remember)
      await loadForUser(await authService.getUser())
    },
    [loadForUser],
  )

  const signUp = React.useCallback(
    async (email: string, password: string, fullName: string) => {
      const result = await authService.signUp(email, password, fullName)
      if (!result.needsVerification) {
        await loadForUser(await authService.getUser())
      }
      return result
    },
    [loadForUser],
  )

  const signOut = React.useCallback(async () => {
    const outgoingId = userRef.current?.id
    loadSeqRef.current += 1
    userRef.current = null
    clearPushPromptSession(outgoingId)
    await pushService.detachOnSignOut().catch(() => {})
    await authService.signOut()
    queryClient.clear()
    setUser(null)
    setProfile(null)
    setProfileError(null)
    setStatus('unauthenticated')
  }, [queryClient])

  const refreshProfile = React.useCallback(async () => {
    const current = userRef.current
    if (!current) return
    const nextProfile = await profileService.get(current.id)
    if (nextProfile && userRef.current?.id === current.id) {
      setProfile(nextProfile)
      setProfileError(null)
    }
  }, [])

  const retryProfile = React.useCallback(async () => {
    if (!userRef.current) return
    setStatus('loading')
    await loadForUser(userRef.current)
  }, [loadForUser])

  const updateProfile = React.useCallback(
    async (patch: Partial<Profile>) => {
      const current = userRef.current
      if (!current) throw new Error('Not signed in')
      const nextProfile = await profileService.update(current.id, patch)
      if (userRef.current?.id === current.id) setProfile(nextProfile)
    },
    [],
  )

  const value = React.useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      profile,
      profileError,
      isDemo: authService.isDemo,
      signIn,
      signUp,
      signOut,
      refreshProfile,
      retryProfile,
      updateProfile,
    }),
    [status, user, profile, profileError, signIn, signUp, signOut, refreshProfile, retryProfile, updateProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = React.useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}

/** Convenience for authenticated feature code — throws if used while signed out. */
export function useRequiredUser(): AuthUser {
  const { user } = useAuth()
  if (!user) throw new Error('Expected an authenticated user')
  return user
}
