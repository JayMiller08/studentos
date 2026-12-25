import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom'
import { RedirectIfAuthenticated, RequireAuth } from '@/app/guards'
import { AppLayout } from '@/app/layouts/app-layout'
import { AuthLayout } from '@/app/layouts/auth-layout'
import { NotFoundPage } from '@/app/pages/not-found-page'
import { RouteError, RouteFallback } from '@/app/route-states'

/** Retired routes redirect cleanly to Dashboard so old PWA bookmarks never 404. */
const RETIRED_APP_PATHS = [
  'planner',
  'assignments',
  'calendar',
  'smart-plan',
  'quiz',
  'quiz/:id',
  'analytics',
  'notes',
  'quests',
  'billing',
  'admin',
] as const

/**
 * Route table. Feature pages are lazy-loaded so each area stays its own chunk;
 * the app shell stays tiny.
 */
const routes: RouteObject[] = [
  {
    path: '/',
    lazy: async () => {
      const { LandingPage } = await import('@/features/landing/landing-page')
      return { element: <LandingPage /> }
    },
  },
  {
    path: '/privacy',
    lazy: async () => {
      const { PrivacyPage } = await import('@/features/landing/privacy-page')
      return { element: <PrivacyPage /> }
    },
  },
  {
    path: '/terms',
    lazy: async () => {
      const { TermsPage } = await import('@/features/landing/terms-page')
      return { element: <TermsPage /> }
    },
  },
  {
    path: '/u/:handle',
    lazy: async () => {
      const { PublicProfilePage } = await import('@/features/squad/public-profile-page')
      return { element: <PublicProfilePage /> }
    },
  },
  {
    path: '/join/:code',
    lazy: async () => {
      const { SquadInvitePage } = await import('@/features/squad/squad-invite-page')
      return { element: <SquadInvitePage /> }
    },
  },

  {
    path: '/auth',
    element: <AuthLayout />,
    children: [
      { index: true, element: <Navigate to="/auth/login" replace /> },
      {
        path: 'login',
        lazy: async () => {
          const { LoginPage } = await import('@/features/auth/login-page')
          return {
            element: (
              <RedirectIfAuthenticated>
                <LoginPage />
              </RedirectIfAuthenticated>
            ),
          }
        },
      },
      {
        path: 'register',
        lazy: async () => {
          const { RegisterPage } = await import('@/features/auth/register-page')
          return {
            element: (
              <RedirectIfAuthenticated>
                <RegisterPage />
              </RedirectIfAuthenticated>
            ),
          }
        },
      },
      {
        path: 'forgot-password',
        lazy: async () => {
          const { ForgotPasswordPage } = await import('@/features/auth/forgot-password-page')
          return {
            element: (
              <RedirectIfAuthenticated>
                <ForgotPasswordPage />
              </RedirectIfAuthenticated>
            ),
          }
        },
      },
      {
        // Reachable while holding a recovery session — must NOT redirect authed users.
        path: 'reset-password',
        lazy: async () => {
          const { ResetPasswordPage } = await import('@/features/auth/reset-password-page')
          return { element: <ResetPasswordPage /> }
        },
      },
      {
        path: 'verify-email',
        lazy: async () => {
          const { VerifyEmailPage } = await import('@/features/auth/verify-email-page')
          return { element: <VerifyEmailPage /> }
        },
      },
      {
        path: 'callback',
        lazy: async () => {
          const { AuthCallbackPage } = await import('@/features/auth/callback-page')
          return { element: <AuthCallbackPage /> }
        },
      },
    ],
  },

  {
    path: '/onboarding',
    lazy: async () => {
      const { OnboardingPage } = await import('@/features/onboarding/onboarding-page')
      return {
        element: (
          <RequireAuth>
            <OnboardingPage />
          </RequireAuth>
        ),
      }
    },
  },

  {
    path: '/app',
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    children: [
      {
        index: true,
        lazy: async () => {
          const { DashboardPage } = await import('@/features/dashboard/dashboard-page')
          return { element: <DashboardPage /> }
        },
      },
      {
        path: 'focus',
        lazy: async () => {
          const { FocusPage } = await import('@/features/focus/focus-page')
          return { element: <FocusPage /> }
        },
      },
      {
        path: 'habits',
        lazy: async () => {
          const { HabitsPage } = await import('@/features/habits/habits-page')
          return { element: <HabitsPage /> }
        },
      },
      {
        path: 'squad',
        lazy: async () => {
          const { SquadPage } = await import('@/features/squad/squad-page')
          return { element: <SquadPage /> }
        },
      },
      {
        path: 'achievements',
        lazy: async () => {
          const { AchievementsPage } = await import('@/features/gamification/achievements-page')
          return { element: <AchievementsPage /> }
        },
      },
      {
        path: 'profile',
        lazy: async () => {
          const { MyProfilePage } = await import('@/features/profile/my-profile-page')
          return { element: <MyProfilePage /> }
        },
      },
      {
        path: 'settings',
        lazy: async () => {
          const { SettingsPage } = await import('@/features/settings/settings-page')
          return { element: <SettingsPage /> }
        },
      },
      ...RETIRED_APP_PATHS.map((path) => ({
        path,
        element: <Navigate to="/app" replace />,
      })),
    ],
  },

  { path: '*', element: <NotFoundPage /> },
]

export const router = createBrowserRouter([
  {
    hydrateFallbackElement: <RouteFallback />,
    errorElement: <RouteError />,
    children: routes,
  },
])
