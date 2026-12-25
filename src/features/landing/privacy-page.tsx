import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { SITE_URL, SUPPORT_EMAIL } from '@/lib/site'

export function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl p-6 py-12">
      <Link to="/" className="text-muted-foreground hover:text-foreground mb-8 inline-flex items-center text-sm">
        <ArrowLeft className="mr-2 h-4 w-4" />
        Back to Home
      </Link>
      <h1 className="mb-6 text-3xl font-bold">Privacy Notice &amp; POPIA Compliance Statement</h1>
      <div className="prose prose-sm sm:prose dark:prose-invert space-y-6">
        <p className="text-muted-foreground">
          <strong>Effective Date:</strong> 23 December 2026 | <strong>Last Updated:</strong> 23 December 2026
        </p>

        <section>
          <h2 className="mb-2 text-xl font-semibold">1. Responsible Party &amp; Overview</h2>
          <p>
            StudentOS (&quot;we&quot;, &quot;us&quot;, or &quot;our&quot;) operates the free focus, habit-tracking, streak,
            and accountability squad platform. We protect your personal information in accordance with South Africa&apos;s{' '}
            <strong>Protection of Personal Information Act 4 of 2013 (&quot;POPIA&quot;)</strong>.
          </p>
          <p>
            <strong>Information Officer Contact:</strong>
            <br />
            Email:{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
              {SUPPORT_EMAIL}
            </a>
            <br />
            Website:{' '}
            <a href={SITE_URL} className="underline">
              {SITE_URL}
            </a>
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">2. Personal Information We Collect</h2>
          <p>We process only the information needed to run StudentOS:</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>
              <strong>Account Information:</strong> Display name, email address, timezone, goals, and authentication
              credentials.
            </li>
            <li>
              <strong>Focus &amp; Habit Activity:</strong> Pomodoro and Deep Work session durations, distraction counts,
              habits, habit check-ins, XP, streaks, streak freezes, and unlocked badges.
            </li>
            <li>
              <strong>Squads (optional):</strong> If you create or join a squad, the handle you choose, your squad role,
              weekly XP, current streak, optional live focus status (Pomodoro / Deep Work — can be disabled in Settings),
              and preset accountability nudges (cheers, focus invites, streak nudges). Other members never see your real
              name, email address, or personal habit list.
            </li>
            <li>
              <strong>Technical Information:</strong> Essential session storage, theme preference, and basic server logs
              for reliability and security. We do <strong>not</strong> run third-party advertising trackers or sell your
              data.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">3. Purpose &amp; Lawful Basis</h2>
          <p>Under Section 11 of POPIA, we process your information to:</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>Operate your account, focus timers, habit tracker, streaks, and badges.</li>
            <li>Provide optional handle-only squad standings, live co-focus status, and rate-limited nudges.</li>
            <li>Deliver opt-in habit, streak, and squad notifications.</li>
            <li>Protect the security and integrity of the platform.</li>
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">4. Third-Party Operators</h2>
          <p>StudentOS relies on two core infrastructure providers:</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Supabase Inc.:</strong> Authentication, PostgreSQL database, and real-time sync powering accounts,
              sessions, habits, streaks, notifications, and squads.
            </li>
            <li>
              <strong>Vercel Inc.:</strong> Hosting and content delivery network serving the web application.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">5. Transborder Data Flows (POPIA Section 72)</h2>
          <p>
            By using StudentOS, you acknowledge that your data may be processed on servers outside South Africa hosted by
            Supabase Inc. and Vercel Inc., subject to contractual data-protection safeguards substantially similar to POPIA.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">6. Your Rights &amp; Data Deletion (POPIA Section 24)</h2>
          <p>
            You may request access to, correction of, or permanent deletion of your personal information by emailing{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
              {SUPPORT_EMAIL}
            </a>
            . Verified deletion requests are completed within 30 days.
          </p>
        </section>

        <section>
          <h2 className="mb-2 text-xl font-semibold">7. Complaints to the Information Regulator</h2>
          <div className="bg-muted my-3 space-y-1 rounded-lg border p-4 text-xs sm:text-sm">
            <p className="font-semibold">The Information Regulator (South Africa)</p>
            <p>
              <strong>Physical Address:</strong> JD House, 27 Stiemens Street, Braamfontein, Johannesburg, 2001
            </p>
            <p>
              <strong>General Enquiries:</strong>{' '}
              <a href="mailto:enquiries@inforegulator.org.za" className="underline">
                enquiries@inforegulator.org.za
              </a>
            </p>
            <p>
              <strong>POPIA Complaints:</strong>{' '}
              <a href="mailto:complaints.IR@inforegulator.org.za" className="underline">
                complaints.IR@inforegulator.org.za
              </a>
            </p>
            <p>
              <strong>Website:</strong>{' '}
              <a
                href="https://inforegulator.org.za/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                https://inforegulator.org.za/
              </a>
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}
