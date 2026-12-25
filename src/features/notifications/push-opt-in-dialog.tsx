import { BellRing, Flame, Loader2, Repeat, Share, SquarePlus, Users } from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useTour } from '@/features/tour/tour-provider'
import { isWebPushConfigured } from '@/lib/env'
import {
  getNotificationPermission,
  getPushSupportState,
  markPushPromptDismissed,
  pushService,
  wasPushPromptDismissed,
} from '@/services/push-service'

const HIGHLIGHTS = [
  {
    icon: Flame,
    title: 'Streak protection',
    body: 'Get an evening heads-up before midnight if your streak still needs activity.',
  },
  {
    icon: Repeat,
    title: 'Daily habit check-ins',
    body: 'Timely nudges for habits still waiting to be ticked off today.',
  },
  {
    icon: Users,
    title: 'Squad nudges & kudos',
    body: 'Know right away when your squad cheers you on or invites you to focus.',
  },
] as const

/**
 * Prompts signed-in users who haven't enabled push notifications yet to turn
 * them on. Held back during onboarding or an active product tour, and shown at
 * most once per login session if dismissed.
 */
export function PushOptInDialog() {
  const { user, profile, updateProfile } = useAuth()
  const { activeTour } = useTour()
  const [open, setOpen] = React.useState(false)
  const [enabling, setEnabling] = React.useState(false)

  const userId = user?.id
  const onboarded = profile?.onboarding_completed ?? false
  const pushEnabled = Boolean(profile?.notification_prefs?.push_enabled)
  const supportState = React.useMemo(getPushSupportState, [])

  React.useEffect(() => {
    if (!userId || !profile || !onboarded || activeTour) {
      setOpen(false)
      return
    }
    if (pushEnabled) {
      setOpen(false)
      return
    }
    if (wasPushPromptDismissed(userId)) {
      setOpen(false)
      return
    }

    const permission = getNotificationPermission()
    if (permission === 'denied') return

    if (isWebPushConfigured) {
      if (supportState === 'unsupported') return
    } else if (permission === 'unsupported') {
      return
    }

    // Avoid stacking on top of another dialog (e.g., WhatsNewDialog) immediately.
    const timer = window.setTimeout(() => {
      if (document.querySelector('[data-slot="dialog-content"]')) return
      setOpen(true)
    }, 350)

    return () => window.clearTimeout(timer)
  }, [userId, profile, onboarded, activeTour, pushEnabled, supportState])

  function dismiss() {
    if (userId) markPushPromptDismissed(userId)
    setOpen(false)
  }

  async function enablePush() {
    if (!profile || enabling) return
    setEnabling(true)
    try {
      if (isWebPushConfigured) {
        await pushService.subscribeCurrentDevice()
      } else if (typeof Notification !== 'undefined') {
        const result = await Notification.requestPermission()
        if (result !== 'granted') {
          toast.error('Notifications were blocked — you can enable them anytime in browser settings.')
          dismiss()
          return
        }
      }

      await updateProfile({
        notification_prefs: {
          ...profile.notification_prefs,
          push_enabled: true,
        },
      })
      toast.success(
        isWebPushConfigured
          ? 'Push notifications enabled on this device'
          : 'Browser notifications enabled',
      )
      setOpen(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to enable push notifications')
      if (getNotificationPermission() === 'denied') {
        dismiss()
      }
    } finally {
      setEnabling(false)
    }
  }

  if (!open) return null

  const needsIosInstall = isWebPushConfigured && supportState === 'ios-install-required'

  return (
    <Dialog open onOpenChange={(next) => !next && !enabling && dismiss()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="bg-primary/10 text-primary mx-auto mb-1 flex size-12 items-center justify-center rounded-2xl sm:mx-0">
            <BellRing aria-hidden className="size-6" />
          </div>
          <DialogTitle>Turn on push notifications</DialogTitle>
          <DialogDescription>
            {needsIosInstall
              ? 'Install StudentOS to your Home Screen to get push reminders on iOS.'
              : 'Stay consistent with reminders and squad activity — even when StudentOS is closed.'}
          </DialogDescription>
        </DialogHeader>

        {needsIosInstall ? (
          <div className="bg-muted/50 rounded-xl border p-3.5 text-sm">
            <p className="text-muted-foreground">
              Tap the Share icon{' '}
              <Share aria-hidden className="text-foreground inline size-4 -translate-y-px" /> then{' '}
              <span className="text-foreground font-medium">Add to Home Screen</span>{' '}
              <SquarePlus aria-hidden className="text-foreground inline size-4 -translate-y-px" />.
              Open StudentOS from your Home Screen to enable push alerts.
            </p>
          </div>
        ) : (
          <ul className="space-y-3 py-1">
            {HIGHLIGHTS.map((item) => (
              <li key={item.title} className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="bg-primary/10 text-primary mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg"
                >
                  <item.icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="text-muted-foreground text-xs">{item.body}</p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <DialogFooter className="sm:flex-col sm:space-x-0">
          {needsIosInstall ? (
            <Button type="button" onClick={dismiss} className="w-full">
              Got it
            </Button>
          ) : (
            <>
              <Button
                type="button"
                onClick={() => void enablePush()}
                disabled={enabling}
                className="w-full"
              >
                {enabling ? <Loader2 className="animate-spin" /> : <BellRing />}
                Enable push notifications
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={dismiss}
                disabled={enabling}
                className="w-full"
              >
                Not now
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
