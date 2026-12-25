import { Check, Copy, Download, ImageDown, Loader2, QrCode, Share2, UserRound } from 'lucide-react'
import * as React from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SectionCard } from '@/components/ui/section-card'
import { useSetProfileHandle } from '@/features/squad/hooks'
import { QrCodeSvg } from '@/features/squad/qr-code-svg'
import { downloadBlob, renderQrCardPng, shareQrCardImage } from '@/lib/qr-card'
import { buildProfileLink, shareOrCopyLink } from '@/lib/squad-invites'
import { handleProblem } from '@/lib/squads'
import { effectiveStreak } from '@/lib/streak'

interface ProfileShareCardProps {
  onOpenScanner?: () => void
  squadName?: string | null
  title?: string
  description?: string
}

/**
 * Handle-only share card (never exposes real name or email).
 * Lets any user claim a unique @handle, copy their profile link, share their
 * profile via Web Share API, share their QR code as a branded PNG image, or
 * save the PNG directly.
 */
export function ProfileShareCard({
  onOpenScanner,
  squadName,
  title = 'Your profile link & QR',
  description = 'Share your handle-only profile so friends can scan and invite you to their squad.',
}: ProfileShareCardProps) {
  const { profile } = useAuth()
  const setHandleMutation = useSetProfileHandle()
  const inputId = React.useId()

  const [draftHandle, setDraftHandle] = React.useState(profile?.handle ?? '')
  const [formError, setFormError] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState(false)
  const [exporting, setExporting] = React.useState<'share' | 'download' | null>(null)
  const copyTimerRef = React.useRef<number | null>(null)

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    }
  }, [])

  const handle = profile?.handle?.trim() || null
  const streak = effectiveStreak(profile)
  const level = profile?.level ?? 1

  function submitHandle(event: React.FormEvent) {
    event.preventDefault()
    const clean = draftHandle.replace(/^@/, '').trim()
    const problem = handleProblem(clean)
    setFormError(problem)
    if (problem) return
    setHandleMutation.mutate(clean, {
      onError: (err) => setFormError(err instanceof Error ? err.message : 'Could not save handle.'),
    })
  }

  if (!handle) {
    return (
      <SectionCard icon={QrCode} title={title} description="Claim a unique handle to unlock your profile link and QR code.">
        <form onSubmit={submitHandle} noValidate className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={inputId}>Choose your handle</Label>
            <div className="flex gap-2">
              <Input
                id={inputId}
                value={draftHandle}
                onChange={(event) => setDraftHandle(event.target.value)}
                maxLength={20}
                autoComplete="off"
                spellCheck={false}
                placeholder="e.g. night_owl"
              />
              <Button type="submit" disabled={setHandleMutation.isPending}>
                {setHandleMutation.isPending ? <Loader2 className="animate-spin" /> : null}
                Claim
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">
              3 to 20 letters, numbers, or underscores. Shown instead of your real name or email.
            </p>
          </div>
          {formError ? (
            <p role="alert" className="text-destructive text-sm">
              {formError}
            </p>
          ) : null}
        </form>
      </SectionCard>
    )
  }

  const profileUrl = buildProfileLink(handle)
  const statLine = `Level ${level} · ${streak} day streak`

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(profileUrl)
      setCopied(true)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast(`Copy failed. Your link is ${profileUrl}`)
    }
  }

  async function shareProfile() {
    const result = await shareOrCopyLink({
      title: `@${handle} on StudentOS`,
      text: `Find @${handle} on StudentOS (${statLine}) to invite them to your squad.`,
      url: profileUrl,
    })
    if (result === 'copied') {
      toast.success('Profile link copied to clipboard.')
    } else if (result === 'failed') {
      toast(`Could not share. Your link is ${profileUrl}`)
    }
  }

  async function exportQr(mode: 'share' | 'download') {
    setExporting(mode)
    try {
      const blob = await renderQrCardPng({
        url: profileUrl,
        handle: `@${handle}`,
        subtitle: squadName ? `Member of ${squadName}` : 'Invite me to your squad',
        statLine,
        footerText: profileUrl.replace(/^https?:\/\//, ''),
        badgeText: 'StudentOS Profile',
        bannerTheme: profile?.banner_theme,
      })
      const filename = `studentos-${handle}.png`
      if (mode === 'download') {
        downloadBlob(blob, filename)
        toast.success('QR image saved.')
      } else {
        const outcome = await shareQrCardImage(
          blob,
          filename,
          `@${handle} on StudentOS`,
          `Scan my QR code to invite @${handle} to your StudentOS squad.`,
        )
        if (outcome === 'downloaded') {
          toast.success('QR image saved (file sharing is unavailable on this browser).')
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not export QR image.')
    } finally {
      setExporting(null)
    }
  }

  return (
    <SectionCard icon={QrCode} title={title} description={description}>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <QrCodeSvg value={profileUrl} label={`QR code for profile @${handle}`} />
        <div className="min-w-0 flex-1 space-y-3 text-center sm:text-left">
          <div>
            <p className="font-display text-lg font-semibold break-all">@{handle}</p>
            <p className="text-muted-foreground text-xs">{statLine}</p>
            <p className="text-muted-foreground mt-1 truncate font-mono text-xs">{profileUrl}</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
            <Button type="button" variant="outline" size="sm" onClick={() => void copyLink()} aria-live="polite">
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied link' : 'Copy profile link'}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => void shareProfile()}>
              <Share2 /> Share profile
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exporting !== null}
              onClick={() => void exportQr('share')}
            >
              {exporting === 'share' ? <Loader2 className="animate-spin" /> : <ImageDown />}
              Share QR image
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={exporting !== null}
              onClick={() => void exportQr('download')}
            >
              {exporting === 'download' ? <Loader2 className="animate-spin" /> : <Download />}
              Save PNG
            </Button>
            {onOpenScanner ? (
              <Button type="button" variant="ghost" size="sm" onClick={onOpenScanner}>
                <QrCode /> Scan QR
              </Button>
            ) : null}
            <Button asChild variant="ghost" size="sm">
              <Link to="/app/profile">
                <UserRound /> View profile
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </SectionCard>
  )
}
