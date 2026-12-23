import { zodResolver } from '@hookform/resolvers/zod'
import { motion } from 'motion/react'
import { ArrowLeft, ArrowRight, Check, Loader2 } from 'lucide-react'
import * as React from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { z } from 'zod'
import { useAuth } from '@/app/providers/auth-provider'
import { Aurora } from '@/components/aurora'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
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
import { GOAL_OPTIONS, MAX_GOALS } from '@/lib/goals'
import { takePendingRedirect } from '@/lib/pending-redirect'
import { cn } from '@/lib/utils'

function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function timezoneOptions(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC', 'Africa/Johannesburg', 'Europe/London', 'America/New_York', 'Asia/Singapore']
  }
}

const VALID_TIMEZONES = new Set(timezoneOptions())

const stepOneSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your name').max(80),
  timezone: z
    .string()
    .trim()
    .min(1, 'Select your timezone')
    .refine((value) => value === 'UTC' || VALID_TIMEZONES.has(value), 'Pick a valid timezone from the list'),
})
type StepOneValues = z.infer<typeof stepOneSchema>

const STEPS = ['About you', 'Your goals'] as const

export function OnboardingPage() {
  const { profile, updateProfile } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = React.useState(0)
  const [saving, setSaving] = React.useState(false)
  const [selectedGoals, setSelectedGoals] = React.useState<string[]>(profile?.goals ?? ['focus'])

  const form = useForm<StepOneValues>({
    resolver: zodResolver(stepOneSchema),
    defaultValues: {
      fullName: profile?.full_name ?? '',
      timezone: profile?.timezone && profile.timezone !== 'UTC' ? profile.timezone : detectTimezone(),
    },
  })

  function toggleGoal(goalId: string) {
    setSelectedGoals((current) => {
      if (current.includes(goalId)) return current.filter((id) => id !== goalId)
      if (current.length >= MAX_GOALS) return current
      return [...current, goalId]
    })
  }

  async function completeOnboarding() {
    setSaving(true)
    try {
      const values = form.getValues()
      await updateProfile({
        full_name: values.fullName,
        timezone: values.timezone,
        goals: selectedGoals,
        onboarding_completed: true,
      })
      toast.success("You're all set — welcome to StudentOS!")
      navigate(takePendingRedirect() ?? '/app', { replace: true })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save your profile')
    } finally {
      setSaving(false)
    }
  }

  const timezones = React.useMemo(timezoneOptions, [])

  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <Aurora />
      <header className="flex h-16 items-center justify-center">
        <Logo />
      </header>

      <div className="mx-auto w-full max-w-md px-4">
        <div
          className="mb-2 flex items-center gap-2"
          role="progressbar"
          aria-valuenow={step + 1}
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-label="Onboarding progress"
        >
          {STEPS.map((label, index) => (
            <React.Fragment key={label}>
              <div
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors',
                  index < step
                    ? 'bg-primary-strong text-primary-foreground'
                    : index === step
                      ? 'bg-primary-strong text-primary-foreground ring-primary/25 shadow-[0_0_16px_var(--glow-primary)] ring-4'
                      : 'bg-muted text-muted-foreground border',
                )}
                aria-hidden
              >
                {index < step ? <Check className="size-4" /> : index + 1}
              </div>
              {index < STEPS.length - 1 ? (
                <div
                  aria-hidden
                  className={cn('h-0.5 flex-1 rounded-full', index < step ? 'bg-primary' : 'bg-muted')}
                />
              ) : null}
            </React.Fragment>
          ))}
        </div>
        <p className="text-muted-foreground mb-4 text-center text-sm">{STEPS[step]}</p>
      </div>

      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-10">
        <motion.div
          key={step}
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          {step === 0 ? (
            <Card className="shadow-e3">
              <CardContent className="pt-1">
                <h1 className="mb-1 text-2xl font-semibold tracking-tight">Welcome to StudentOS</h1>
                <p className="text-muted-foreground mb-5 text-sm">
                  Your timezone keeps daily habits, streaks, and squad weeks accurate.
                </p>
                <Form {...form}>
                  <form className="space-y-4" onSubmit={form.handleSubmit(() => setStep(1))} noValidate>
                    <FormField
                      control={form.control}
                      name="fullName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Display name</FormLabel>
                          <FormControl>
                            <Input autoComplete="name" placeholder="Alex" {...field} />
                          </FormControl>
                          <FormDescription>Only you see this — squads use a separate handle.</FormDescription>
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
                            <Input list="timezone-options" autoComplete="off" {...field} />
                          </FormControl>
                          <datalist id="timezone-options">
                            {timezones.map((tz) => (
                              <option key={tz} value={tz} />
                            ))}
                          </datalist>
                          <FormDescription>Detected automatically — change if needed.</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <Button type="submit" className="w-full">
                      Continue <ArrowRight />
                    </Button>
                  </form>
                </Form>
              </CardContent>
            </Card>
          ) : (
            <Card className="shadow-e3">
              <CardContent className="pt-1">
                <h1 className="mb-1 text-2xl font-semibold tracking-tight">What are your goals?</h1>
                <p className="text-muted-foreground mb-5 text-sm">
                  Choose 1 to {MAX_GOALS}. You can change these anytime in settings.
                </p>
                <div className="space-y-2.5" role="group" aria-label="Goals">
                  {GOAL_OPTIONS.map((goal) => {
                    const selected = selectedGoals.includes(goal.id)
                    const disabled = !selected && selectedGoals.length >= MAX_GOALS
                    return (
                      <button
                        key={goal.id}
                        type="button"
                        onClick={() => toggleGoal(goal.id)}
                        aria-pressed={selected}
                        disabled={disabled}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-xl border p-4 text-left transition-colors',
                          selected ? 'border-primary bg-primary/5' : 'hover:bg-accent disabled:opacity-40',
                        )}
                      >
                        <span aria-hidden className="text-xl">
                          {goal.emoji}
                        </span>
                        <span className="flex-1 font-medium">{goal.label}</span>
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
                </div>
                {selectedGoals.length === 0 ? (
                  <p className="text-destructive mt-3 text-sm" role="alert">
                    Choose at least one goal to continue.
                  </p>
                ) : null}
                <div className="mt-5 flex gap-2">
                  <Button type="button" variant="outline" onClick={() => setStep(0)}>
                    <ArrowLeft /> Back
                  </Button>
                  <Button
                    className="flex-1"
                    disabled={saving || selectedGoals.length === 0}
                    onClick={() => void completeOnboarding()}
                  >
                    {saving ? <Loader2 className="animate-spin" /> : null}
                    Finish setup
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </motion.div>
      </main>
    </div>
  )
}
