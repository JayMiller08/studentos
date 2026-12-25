import * as React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { PageLoader } from '@/components/ui/spinner'
import { takePendingRedirect } from '@/lib/pending-redirect'
import { authService } from '@/services/auth-service'

const TIMEOUT_MS = 8000

function readCallbackError(): string | null {
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const code = search.get('error') ?? hash.get('error')
  if (!code) return null
  return (
    search.get('error_description') ??
    hash.get('error_description') ??
    'Sign-in was cancelled or the link could not be verified.'
  )
}

export function AuthCallbackPage() {
  const navigate = useNavigate()
  const [errorMessage, setErrorMessage] = React.useState<string | null>(() => readCallbackError())

  React.useEffect(() => {
    if (errorMessage) return
    let done = false

    const finish = () => {
      if (!done) {
        done = true
        navigate(takePendingRedirect() ?? '/app', { replace: true })
      }
    }

    void authService.getUser().then((user) => {
      if (user) finish()
    })
    const unsubscribe = authService.onAuthStateChange((user) => {
      if (user) finish()
    })
    const timer = setTimeout(() => {
      if (!done) setErrorMessage('The confirmation link may have expired or already been used.')
    }, TIMEOUT_MS)

    return () => {
      unsubscribe()
      clearTimeout(timer)
    }
  }, [navigate, errorMessage])

  if (errorMessage) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
          <div className="space-y-1">
            <h1 className="text-lg font-semibold">That didn&apos;t work</h1>
            <p className="text-muted-foreground text-sm">{errorMessage}</p>
          </div>
          <Button asChild>
            <Link to="/auth/login">Go to sign in</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return <PageLoader label="Confirming your account" />
}
