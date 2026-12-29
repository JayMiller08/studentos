import { zodResolver } from '@hookform/resolvers/zod'
import { Bell, Check, Compass, Languages, Loader2, Monitor, Moon, Palette, Send, Sun, Target, UserRound } from 'lucide-react'
import * as React from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { z } from 'zod'
import { useAuth } from '@/app/providers/auth-provider'
import { useTheme } from '@/app/providers/theme-provider'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTour } from '@/features/tour/tour-provider'
import { isWebPushConfigured } from '@/lib/env'
import { GOAL_OPTIONS, MAX_GOALS } from '@/lib/goals'
import { buildProfileLink } from '@/lib/squad-invites'
import { HANDLE_PATTERN, SQUAD_MESSAGES } from '@/lib/squads'
import { cn } from '@/lib/utils'
import { profileService } from '@/services/profile-service'
import {
  getNotificationPermission,
  getPushSupportState,
  pushService,
} from '@/services/push-service'
import { squadService } from '@/services/squad-service'
import type { NotificationPrefs } from '@/types/models'

function supportedTimezones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC', 'Africa/Johannesburg', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Asia/Singapore']
  }
}

const VALID_TIMEZONES = new Set(supportedTimezones())

const profileSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your name').max(80),
  handle: z
    .string()
    .trim()
    .transform((v) => v.replace(/^@/, ''))
    .refine((v) => v === '' || HANDLE_PATTERN.test(v), SQUAD_MESSAGES.handle),
  timezone: z
    .string()
    .trim()
    .min(1, 'Timezone is required')
    .refine((value) => value === 'UTC' || VALID_TIMEZONES.has(value), 'Pick a valid IANA timezone from the list'),
})
type ProfileValues = z.infer<typeof profileSchema>

const NOTIFICATION_OPTIONS: Array<{ key: keyof NotificationPrefs; label: string; description: string }> = [
  { key: 'habits', label: 'Habit reminders', description: 'Daily nudges for habits still unchecked today' },
  { key: 'streaks', label: 'Streak-at-risk alerts', description: 'Evening reminder when your streak needs activity today' },
  {
    key: 'squads',
    label: 'Squad & friend alerts',
    description: 'Live focus alerts when squadmates start focusing, friend requests, squad invites, and nudges',
  },
  { key: 'share_focus_status', label: 'Share live focus status', description: 'Let your squad see when you are in a Pomodoro or Deep Work block' },
  { key: 'study_reminders', label: 'Focus reminders', description: 'Helpful prompts to start a focus session' },
  { key: 'email_digest', label: 'Weekly email digest', description: 'Optional weekly summary when email delivery is enabled' },
]

function ProfileTab() {
  const { user, profile, updateProfile, retryProfile } = useAuth()
  const timezones = React.useMemo(supportedTimezones, [])

  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    values: {
      fullName: profile?.full_name ?? '',
      handle: profile?.handle ?? '',
      timezone: profile?.timezone ?? 'UTC',
    },
  })

  async function onSubmit(values: ProfileValues) {
    try {
      await updateProfile({
        full_name: values.fullName,
        timezone: values.timezone,
      })
      if (values.handle && values.handle !== (profile?.handle ?? '') && user) {
        await profileService.setHandle(user.id, values.handle)
        await retryProfile()
      }
      toast.success('Profile updated')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save profile changes')
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <UserRound aria-hidden className="text-primary" /> Profile
        </CardTitle>
        <CardDescription>Your name and timezone for accurate streaks and daily check-ins</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-1 gap-4 sm:grid-cols-2" noValidate>
            <FormField
              control={form.control}
              name="fullName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Full name</FormLabel>
                  <FormControl>
                    <Input autoComplete="name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="handle"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Public handle</FormLabel>
                  <FormControl>
                    <Input
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={20}
                      placeholder="e.g. night_owl"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    {field.value && HANDLE_PATTERN.test(field.value.replace(/^@/, ''))
                      ? `Profile link: ${buildProfileLink(field.value.replace(/^@/, ''))}`
                      : 'Shown to squads & on your QR card — never your real name or email.'}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="timezone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Timezone</FormLabel>
                  <FormControl>
                    <Input list="settings-timezones" autoComplete="off" {...field} />
                  </FormControl>
                  <datalist id="settings-timezones">
                    {timezones.map((tz) => (
                      <option key={tz} value={tz} />
                    ))}
                  </datalist>
                  <FormDescription>
                    Timezone changes are limited to once every 7 days to protect streaks.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="sm:col-span-2">
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : null}
                Save changes
              </Button>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}

function GoalsCard() {
  const { profile, updateProfile } = useAuth()
  const goals = profile?.goals ?? []
  const [saving, setSaving] = React.useState(false)

  async function toggleGoal(goalId: string) {
    const alreadySelected = goals.includes(goalId)
    if (!alreadySelected && goals.length >= MAX_GOALS) return
    const next = alreadySelected ? goals.filter((id) => id !== goalId) : [...goals, goalId]
    setSaving(true)
    try {
      await updateProfile({ goals: next })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update goals')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <Target aria-hidden className="text-primary" /> Goals
        </CardTitle>
        <CardDescription>
          What you want to focus on — choose 1 to {MAX_GOALS}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2.5">
        {GOAL_OPTIONS.map((goal) => {
          const selected = goals.includes(goal.id)
          const disabled = saving || (!selected && goals.length >= MAX_GOALS)
          return (
            <button
              key={goal.id}
              type="button"
              onClick={() => void toggleGoal(goal.id)}
              aria-pressed={selected}
              disabled={disabled}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl border p-3.5 text-left transition-colors',
                selected ? 'border-primary bg-primary/5' : 'hover:bg-accent disabled:opacity-40',
              )}
            >
              <span aria-hidden className="text-lg">
                {goal.emoji}
              </span>
              <span className="flex-1 text-sm font-medium">{goal.label}</span>
              <span
                aria-hidden
                className={cn(
                  'flex size-5 items-center justify-center rounded-md border transition-colors',
                  selected ? 'bg-primary border-primary text-primary-foreground' : '',
                )}
              >
                {selected ? <Check className="size-3.5" strokeWidth={3} /> : null}
              </span>
            </button>
          )
        })}
        {goals.length === 0 ? (
          <p className="text-muted-foreground text-sm" role="alert">
            Choose at least one goal.
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}

function AppearanceTab() {
  const { theme, setTheme } = useTheme()
  const { profile, updateProfile } = useAuth()
  const { resetAll } = useTour()
  const navigate = useNavigate()

  const options = [
    { value: 'light' as const, label: 'Light', icon: Sun },
    { value: 'dark' as const, label: 'Dark', icon: Moon },
    { value: 'system' as const, label: 'System', icon: Monitor },
  ]

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5">
            <Palette aria-hidden className="text-primary" /> Theme
          </CardTitle>
          <CardDescription>How StudentOS looks on this device</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Theme">
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={theme === option.value}
                onClick={() => setTheme(option.value)}
                className={cn(
                  'flex flex-col items-center gap-2 rounded-xl border p-4 text-sm font-medium transition-colors',
                  theme === option.value ? 'border-primary bg-primary/5' : 'hover:bg-accent',
                )}
              >
                <option.icon aria-hidden className="size-5" />
                {option.label}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5">
            <Languages aria-hidden className="text-primary" /> Language
          </CardTitle>
          <CardDescription>Interface language</CardDescription>
        </CardHeader>
        <CardContent>
          <Select
            value={profile?.language ?? 'en'}
            onValueChange={(value) => {
              void updateProfile({ language: value }).catch((error) =>
                toast.error(error instanceof Error ? error.message : 'Unable to save language'),
              )
            }}
          >
            <SelectTrigger className="w-full sm:w-64" aria-label="Language">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="en">English</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5">
            <Compass aria-hidden className="text-primary" /> Product tours
          </CardTitle>
          <CardDescription>
            Every page has a short walkthrough that plays the first time you open it. Replay the one
            for the page you are on with the compass in the top bar — or start them all over.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant="outline"
            onClick={() => {
              void resetAll()
                .then(() => {
                  toast.success('Tours reset — each page will introduce itself again')
                  navigate('/app')
                })
                .catch((error) =>
                  toast.error(error instanceof Error ? error.message : 'Unable to reset tours'),
                )
            }}
          >
            <Compass /> Reset all tours
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}

function NotificationsTab() {
  const { user, profile, updateProfile } = useAuth()
  const prefs = profile?.notification_prefs
  const supportState = React.useMemo(getPushSupportState, [])
  const [permission, setPermission] = React.useState(getNotificationPermission)
  const [pushBusy, setPushBusy] = React.useState(false)
  const [testingPush, setTestingPush] = React.useState(false)

  async function togglePref(key: keyof NotificationPrefs, value: boolean) {
    if (!prefs) return
    try {
      await updateProfile({ notification_prefs: { ...prefs, [key]: value } })
      if (key === 'share_focus_status' && !value && user) {
        void squadService.setFocusStatus(user.id, null).catch(() => {})
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update preference')
    }
  }

  async function togglePush(enabled: boolean) {
    if (!prefs || pushBusy) return
    setPushBusy(true)
    try {
      if (enabled) {
        if (isWebPushConfigured) {
          await pushService.subscribeCurrentDevice()
          setPermission(getNotificationPermission())
        } else if (typeof Notification !== 'undefined') {
          const result = await Notification.requestPermission()
          setPermission(result)
          if (result !== 'granted') {
            toast.error('Browser notifications were blocked — enable them in your browser settings.')
            return
          }
        }
        await updateProfile({ notification_prefs: { ...prefs, push_enabled: true } })
        toast.success(
          isWebPushConfigured
            ? 'Push notifications enabled on this device'
            : 'Browser notifications enabled',
        )
      } else {
        if (isWebPushConfigured) {
          await pushService.unsubscribeCurrentDevice()
        }
        await updateProfile({ notification_prefs: { ...prefs, push_enabled: false } })
        toast.success('Push notifications turned off')
      }
    } catch (error) {
      setPermission(getNotificationPermission())
      toast.error(error instanceof Error ? error.message : 'Unable to update notification setting')
    } finally {
      setPushBusy(false)
    }
  }

  async function sendTestNotification() {
    if (testingPush) return
    setTestingPush(true)
    try {
      // Ensure this device has an active subscription before sending the test.
      await pushService.subscribeCurrentDevice()
      const res = await pushService.sendTestPush()
      if (res.sent > 0) {
        toast.success('Test notification sent — check your system notifications')
      } else {
        toast.error('No devices accepted the test notification. Try toggling push off and back on.')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to send test notification')
    } finally {
      setTestingPush(false)
    }
  }

  const pushSwitchDisabled =
    pushBusy ||
    (isWebPushConfigured && supportState !== 'supported')

  const pushHelperMessage = React.useMemo(() => {
    if (isWebPushConfigured && supportState === 'ios-install-required') {
      return 'On iPhone and iPad, tap Share → Add to Home Screen, then open StudentOS from your Home Screen to enable push notifications.'
    }
    if (isWebPushConfigured && supportState === 'unsupported') {
      return 'This browser does not support Web Push notifications.'
    }
    if (permission === 'denied') {
      return 'Notifications are currently blocked in your browser settings for this site.'
    }
    return null
  }, [supportState, permission])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <Bell aria-hidden className="text-primary" /> Notifications &amp; Privacy
        </CardTitle>
        <CardDescription>Choose what StudentOS reminds you about and what your squad sees</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <Label htmlFor="pref-push">
                {isWebPushConfigured ? 'Push notifications' : 'Browser notifications'}
              </Label>
              <p className="text-muted-foreground mt-0.5 text-sm">
                {isWebPushConfigured
                  ? 'Receive reminders, squad nudges, and kudos on this device — even when StudentOS is closed'
                  : 'Show reminders on this device while StudentOS is open'}
              </p>
            </div>
            <Switch
              id="pref-push"
              checked={prefs?.push_enabled ?? false}
              disabled={pushSwitchDisabled}
              onCheckedChange={(checked) => void togglePush(checked)}
            />
          </div>
          {pushHelperMessage ? (
            <p className="text-muted-foreground text-xs" role="status">
              {pushHelperMessage}
            </p>
          ) : null}
          {isWebPushConfigured && prefs?.push_enabled && supportState === 'supported' && permission !== 'denied' ? (
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={testingPush}
                onClick={() => void sendTestNotification()}
              >
                {testingPush ? <Loader2 className="animate-spin" /> : <Send />}
                Send test notification
              </Button>
            </div>
          ) : null}
        </div>
        {NOTIFICATION_OPTIONS.map((option) => (
          <div key={option.key} className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <Label htmlFor={`pref-${option.key}`}>{option.label}</Label>
              <p className="text-muted-foreground mt-0.5 text-sm">{option.description}</p>
            </div>
            <Switch
              id={`pref-${option.key}`}
              checked={
                option.key === 'share_focus_status'
                  ? prefs?.share_focus_status !== false
                  : Boolean(prefs?.[option.key])
              }
              onCheckedChange={(checked) => void togglePref(option.key, checked)}
            />
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Manage your profile, preferences, privacy and notifications" />
      <Tabs defaultValue="profile">
        <TabsList data-tour="settings-tabs" className="w-full sm:w-auto">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
        </TabsList>
        <TabsContent value="profile" className="mt-4 space-y-4">
          <ProfileTab />
          <GoalsCard />
        </TabsContent>
        <TabsContent value="appearance" className="mt-4">
          <AppearanceTab />
        </TabsContent>
        <TabsContent value="notifications" className="mt-4">
          <NotificationsTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
