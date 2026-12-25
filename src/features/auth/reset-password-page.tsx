import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import * as React from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { PageLoader } from '@/components/ui/spinner'
import { resetPasswordSchema, type ResetPasswordValues } from '@/features/auth/schemas'
import { authService } from '@/services/auth-service'

export function ResetPasswordPage() {
  const navigate = useNavigate()
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [sessionState, setSessionState] = React.useState<'checking' | 'ready' | 'missing'>(
    authService.isDemo ? 'missing' : 'checking',
  )

  React.useEffect(() => {
    if (authService.isDemo) return
    let active = true
    void authService.getUser().then((user) => {
      if (active) setSessionState(user ? 'ready' : 'missing')
    })
    const unsubscribe = authService.onAuthStateChange((user) => {
      if (active && user) setSessionState('ready')
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  })

  async function onSubmit(values: ResetPasswordValues) {
    setSubmitError(null)
    try {
      await authService.updatePassword(values.password)
      toast.success('Password updated — welcome back!')
      navigate('/app', { replace: true })
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : 'Unable to update the password. The link may have expired — request a new one.',
      )
    }
  }

  if (sessionState === 'checking') {
    return <PageLoader label="Checking recovery link" />
  }

  if (sessionState === 'missing') {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
          <div className="space-y-1">
            <h1 className="text-lg font-semibold">
              {authService.isDemo ? 'Not available in demo mode' : 'Reset link expired or missing'}
            </h1>
            <p className="text-muted-foreground text-sm">
              {authService.isDemo
                ? 'Local demo mode has no password to reset.'
                : 'Open the password reset link from your email or request a new one.'}
            </p>
          </div>
          <Button asChild>
            <Link to={authService.isDemo ? '/auth/login' : '/auth/forgot-password'}>
              {authService.isDemo ? 'Back to sign in' : 'Request a new link'}
            </Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="text-center">
        <CardTitle className="text-xl">Choose a new password</CardTitle>
        <CardDescription>Set a strong password you haven&apos;t used before</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>New password</FormLabel>
                  <FormControl>
                    <Input type="password" autoComplete="new-password" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="confirmPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Confirm password</FormLabel>
                  <FormControl>
                    <Input type="password" autoComplete="new-password" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {submitError ? (
              <p role="alert" className="text-destructive text-sm">
                {submitError}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Update password
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}
