import {
  ArrowRight,
  Check,
  ChevronDown,
  Flame,
  Repeat,
  Sparkles,
  Timer,
  Users,
  Zap,
} from 'lucide-react'
import * as React from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/app/providers/auth-provider'
import { Logo } from '@/components/logo'
import { ThemeToggle } from '@/components/theme-toggle'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { isSupabaseConfigured } from '@/lib/env'
import { SITE_HOST } from '@/lib/site'
import { cn } from '@/lib/utils'

const FEATURES = [
  {
    icon: Timer,
    title: 'Focus timers that stick',
    body: 'Run Pomodoro cycles or open-ended Deep Work with offline ambient sound, distraction tracking, and reload-safe state.',
  },
  {
    icon: Repeat,
    title: 'Flexible habit tracking',
    body: 'Track daily, weekly, or monthly habits including multi-count targets — backed by a crisp 12-week heatmap.',
  },
  {
    icon: Flame,
    title: 'Streaks & real momentum',
    body: 'Both focus sessions and habits advance your streak. Earn streak freezes, XP, levels, and milestone badges.',
  },
  {
    icon: Users,
    title: 'Accountability squads',
    body: 'Join a private 3–6 person squad by code. See handle-only weekly XP, live co-focusing status, and send quick cheers or nudges.',
  },
]

const FAQS = [
  {
    q: 'Is StudentOS really free?',
    a: 'Yes — 100% free with no ads, no paywalls, and no credit card required.',
  },
  {
    q: 'What can my squad see about me?',
    a: 'Only the handle you pick for your squad, your weekly XP, your current streak, your live focusing status (which you can turn off in Settings), and preset nudges. Never your real name, email, or personal habits.',
  },
  {
    q: 'Does it work on my phone and offline?',
    a: 'StudentOS is a mobile-first progressive web app. Install it to your home screen on Android, iOS, or desktop — the timer and ambient sound even work offline.',
  },
  {
    q: 'What counts toward my daily streak?',
    a: 'Completing a focus session (Pomodoro or Deep Work) or finishing a habit check-in advances your streak. You also start with a streak freeze to cover a missed day.',
  },
]

function Header() {
  const { status } = useAuth()
  return (
    <header className="bg-background/80 sticky top-0 z-40 border-b backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 md:px-6">
        <Link to="/" aria-label="StudentOS home">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-6 text-sm font-medium md:flex" aria-label="Sections">
          <a href="#features" className="text-muted-foreground hover:text-foreground transition-colors">
            Features
          </a>
          <a href="#how-it-works" className="text-muted-foreground hover:text-foreground transition-colors">
            How it works
          </a>
          <a href="#faq" className="text-muted-foreground hover:text-foreground transition-colors">
            FAQ
          </a>
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          {status === 'authenticated' ? (
            <Button asChild size="sm">
              <Link to="/app">Open app</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
                <Link to="/auth/login">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/auth/register">Get started</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  )
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div
        aria-hidden
        className="from-primary/10 pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b to-transparent"
      />
      <div className="mx-auto max-w-6xl px-4 py-20 text-center md:px-6 md:py-28">
        <Badge variant="secondary" className="mx-auto mb-5">
          <Sparkles className="size-3" /> 100% free · No ads · Built for consistency
        </Badge>
        <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight text-balance md:text-6xl">
          Focus deeply, build habits,{' '}
          <span className="from-primary bg-gradient-to-r to-indigo-500 bg-clip-text text-transparent">
            keep your streak alive
          </span>
        </h1>
        <p className="text-muted-foreground mx-auto mt-5 max-w-2xl text-lg text-pretty">
          StudentOS brings Pomodoro &amp; deep work timers, daily habit tracking, streak freezes, and
          private accountability squads into one calm, fast app.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link to="/auth/register">
              Start free <ArrowRight />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to={isSupabaseConfigured ? '/auth/login' : '/app'}>
              {isSupabaseConfigured ? 'Sign in' : 'Try the live demo'}
            </Link>
          </Button>
        </div>
        <p className="text-muted-foreground mt-3 text-sm">Free forever · No credit card · Privacy-first squads</p>

        <HeroPreview />
      </div>
    </section>
  )
}

function HeroPreview() {
  return (
    <div className="mx-auto mt-14 max-w-4xl">
      <div className="bg-card overflow-hidden rounded-2xl border shadow-2xl">
        <div className="bg-muted/50 flex items-center gap-1.5 border-b px-4 py-3">
          <span className="size-3 rounded-full bg-red-400" />
          <span className="size-3 rounded-full bg-yellow-400" />
          <span className="size-3 rounded-full bg-green-400" />
          <span className="text-muted-foreground ml-3 text-xs">{SITE_HOST}/app</span>
        </div>
        <div className="grid grid-cols-1 gap-4 p-5 text-left sm:grid-cols-3">
          <div className="from-primary/10 border-primary/20 rounded-xl border bg-gradient-to-br to-transparent p-4 sm:col-span-2">
            <p className="text-primary flex items-center gap-1.5 text-xs font-medium">
              <Timer className="size-3.5" /> Focus session
            </p>
            <p className="mt-1.5 font-semibold">25:00 Pomodoro · Ready</p>
            <p className="text-muted-foreground text-sm">
              Focusing now: @maya (Pomodoro) · @leo (Deep work)
            </p>
            <div className="bg-primary/15 mt-3 h-1.5 w-full overflow-hidden rounded-full">
              <div className="bg-primary h-full w-[65%] rounded-full" />
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2 rounded-lg border p-2.5">
              <Zap className="text-primary size-4" />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium">Level 4 · 980 XP</p>
                <p className="text-muted-foreground text-[11px]">12-day streak · 1 freeze</p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg border p-2.5">
              <Users className="text-primary size-4" />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium">Squad · 1st this week</p>
                <p className="text-muted-foreground text-[11px]">4 members active</p>
              </div>
            </div>
          </div>
          {['Morning review', 'Drink 8 glasses (6/8)', 'Evening stretch'].map((habit, i) => (
            <div key={habit} className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
              <span
                className={cn(
                  'flex size-4 items-center justify-center rounded-full border',
                  i === 0 && 'bg-success border-success text-white',
                )}
              >
                {i === 0 ? <Check className="size-3" strokeWidth={3} /> : null}
              </span>
              <span className={cn('truncate', i === 0 && 'text-muted-foreground line-through')}>
                {habit}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Features() {
  return (
    <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 md:px-6">
      <div className="mx-auto max-w-2xl text-center">
        <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Four tools, zero clutter</h2>
        <p className="text-muted-foreground mt-3 text-lg">
          Everything you need to sit down, stay consistent, and show up alongside friends.
        </p>
      </div>
      <div className="mt-14 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((feature) => (
          <Card key={feature.title} className="gap-3 py-5">
            <CardContent className="space-y-2">
              <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-lg">
                <feature.icon aria-hidden className="size-5" />
              </div>
              <h3 className="font-semibold">{feature.title}</h3>
              <p className="text-muted-foreground text-sm">{feature.body}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  )
}

function HowItWorks() {
  const steps = [
    {
      icon: Timer,
      title: 'Run a focus block',
      body: 'Start a Pomodoro or Deep Work timer with local ambient sound that works even offline.',
    },
    {
      icon: Repeat,
      title: 'Check off daily habits',
      body: 'Track single or multi-count habits and keep your streak alive — with freezes for tough days.',
    },
    {
      icon: Users,
      title: 'Show up with your squad',
      body: 'Share an 8-character code, see who is focusing live, and send a cheer or streak nudge.',
    },
  ]
  return (
    <section id="how-it-works" className="bg-muted/40 scroll-mt-20 border-y">
      <div className="mx-auto max-w-6xl px-4 py-20 md:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-bold tracking-tight md:text-4xl">How it works</h2>
          <p className="text-muted-foreground mt-3 text-lg">Three simple habits that compound every week.</p>
        </div>
        <div className="mt-14 grid grid-cols-1 gap-8 md:grid-cols-3">
          {steps.map((step, index) => (
            <div key={step.title} className="text-center">
              <div className="bg-card relative mx-auto flex size-14 items-center justify-center rounded-2xl border shadow-sm">
                <step.icon aria-hidden className="text-primary size-6" />
                <span className="bg-primary text-primary-foreground absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full text-xs font-bold">
                  {index + 1}
                </span>
              </div>
              <h3 className="mt-4 font-semibold">{step.title}</h3>
              <p className="text-muted-foreground mx-auto mt-1.5 max-w-xs text-sm">{step.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = React.useState(false)
  return (
    <div className="border-b">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-4 py-4 text-left font-medium"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {q}
        <ChevronDown className={cn('text-muted-foreground size-5 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open ? <p className="text-muted-foreground pb-4 text-sm">{a}</p> : null}
    </div>
  )
}

function Faq() {
  return (
    <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-20 md:px-6">
      <div className="text-center">
        <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Questions &amp; answers</h2>
      </div>
      <div className="mt-10">
        {FAQS.map((faq) => (
          <FaqItem key={faq.q} q={faq.q} a={faq.a} />
        ))}
      </div>
    </section>
  )
}

function FinalCta() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-20 md:px-6">
      <div className="from-primary relative overflow-hidden rounded-3xl bg-gradient-to-br to-indigo-600 px-6 py-16 text-center text-white">
        <h2 className="text-3xl font-bold tracking-tight text-balance md:text-4xl">
          Start your streak today — it&apos;s free
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-white/90">
          Simple focus timers, reliable habits, and small accountability squads that keep you showing up.
        </p>
        <Button asChild size="lg" variant="secondary" className="mt-8">
          <Link to="/auth/register">
            Create free account <ArrowRight />
          </Link>
        </Button>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="border-t">
      <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm md:flex-row md:px-6">
        <Logo />
        <p>&copy; {new Date().getFullYear()} StudentOS. All rights reserved.</p>
        <div className="flex flex-wrap justify-center gap-4">
          <a href="#features" className="hover:text-foreground transition-colors">
            Features
          </a>
          <Link to="/privacy" className="hover:text-foreground transition-colors">
            Privacy
          </Link>
          <Link to="/terms" className="hover:text-foreground transition-colors">
            Terms
          </Link>
          <Link to="/auth/login" className="hover:text-foreground transition-colors">
            Sign in
          </Link>
        </div>
      </div>
    </footer>
  )
}

export function LandingPage() {
  return (
    <div className="bg-background min-h-dvh">
      <Header />
      <main>
        <Hero />
        <Features />
        <HowItWorks />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </div>
  )
}
