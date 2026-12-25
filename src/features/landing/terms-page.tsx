import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { absoluteUrl, SUPPORT_EMAIL } from '@/lib/site'

export function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl p-6 py-12">
      <Link to="/" className="text-muted-foreground hover:text-foreground mb-8 inline-flex items-center text-sm">
        <ArrowLeft className="mr-2 h-4 w-4" />
        Back to Home
      </Link>
      <h1 className="mb-6 text-3xl font-bold">Terms of Service</h1>
      <div className="prose prose-sm sm:prose dark:prose-invert space-y-6">
        <p className="text-muted-foreground">
          <strong>Effective Date:</strong> 23 December 2026 | <strong>Last Updated:</strong> 23 December 2026
        </p>

        <section>
          <h2 className="mb-2 text-xl font-semibold">1. Acceptance of Terms</h2>
          <p>
            By creating an account or using <strong>StudentOS</strong>, you agree to these Terms of Service and our{' '}
            <Link to="/privacy" className="underline">
              Privacy Policy
            </Link>
            .
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">2. Description of Services</h2>
          <p>StudentOS is provided free of charge and includes:</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>
              <strong>Focus Timers:</strong> Pomodoro cycles, open-ended Deep Work sessions, distraction tracking, and
              locally generated ambient sound.
            </li>
            <li>
              <strong>Habit Tracking &amp; Streaks:</strong> Daily, weekly, and monthly habits (including multi-count
              targets), heatmaps, XP, levels, streak freezes, and milestone badges.
            </li>
            <li>
              <strong>Study Squads:</strong> Private 3–6 person accountability groups with handle-only standings, optional
              live co-focus status, and preset template nudges.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">3. Accounts &amp; Conduct</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>You must be at least 13 years old to use StudentOS (with parental consent if under 18).</li>
            <li>Keep your login credentials confidential and notify us immediately of unauthorized access.</li>
            <li>Choose respectful squad handles. Squad owners may remove members or rotate invite codes at any time.</li>
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">4. Acceptable Use</h2>
          <p>You agree not to:</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>Exploit, tamper with, or automate requests against StudentOS APIs, XP systems, or squad invite codes.</li>
            <li>Attempt unauthorized access to other users&apos; accounts or backend infrastructure.</li>
            <li>Use StudentOS for any unlawful purpose.</li>
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">5. Limitation of Liability</h2>
          <p>
            StudentOS is provided &quot;as is&quot; without warranties of uninterrupted availability. To the maximum extent
            permitted by South African law, StudentOS is not liable for indirect, incidental, or consequential damages
            arising from use of the service.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">6. Governing Law</h2>
          <p>
            These Terms are governed by the laws of the <strong>Republic of South Africa</strong>.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">7. Contact</h2>
          <p>
            Email:{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
              {SUPPORT_EMAIL}
            </a>
            <br />
            Website:{' '}
            <a href={absoluteUrl('/terms')} className="underline">
              {absoluteUrl('/terms')}
            </a>
          </p>
        </section>
      </div>
    </div>
  )
}
