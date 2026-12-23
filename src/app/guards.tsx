import type * as React from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/app/providers/auth-provider'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PageLoader } from '@/components/ui/spinner'
import { takePendingRedirect } from '@/lib/pending-redirect'

/** Blocks a route until the user is signed in, profile is loaded, and onboarded. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { status, profile, profileError, retryProfile, signOut } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <PageLoader label="Signing you in" />

  if (status === 'unauthenticated') {
    const from = `${location.pathname}${location.search}${location.hash}`
    return <Navigate to="/auth/login" state={{ from }} replace />
  }

  if (profileError || !profile) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Couldn&apos;t load your profile</CardTitle>
            <CardDescription>
              {profileError ?? 'Your account signed in, but your profile could not be loaded.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button onClick={() => void retryProfile()}>Try again</Button>
            <Button variant="outline" onClick={() => void signOut()}>
              Sign out
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const isOnboardingRoute = location.pathname.startsWith('/onboarding')
  if (!profile.onboarding_completed && !isOnboardingRoute) {
    return <Navigate to="/onboarding" replace />
  }
  if (profile.onboarding_completed && isOnboardingRoute) {
    return <Navigate to="/app" replace />
  }

  return children
}

/** Keeps signed-in users out of the auth pages. */
export function RedirectIfAuthenticated({ children }: { children: React.ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <PageLoader />
  if (status === 'authenticated') {
    const pending = takePendingRedirect()
    const from = (location.state as { from?: string } | null)?.from
    const safeFrom = pending ?? (from && from.startsWith('/') && !from.startsWith('//') ? from : '/app')
    return <Navigate to={safeFrom} replace />
  }
  return children
}
