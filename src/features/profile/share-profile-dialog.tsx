import { Check, Copy, Download, ImageDown, Loader2, Share2 } from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { QrCodeSvg } from '@/features/squad/qr-code-svg'
import { downloadBlob, renderQrCardPng, shareQrCardImage } from '@/lib/qr-card'
import { buildProfileLink, shareOrCopyLink } from '@/lib/squad-invites'
import type { BannerThemeId } from '@/types/models'

export interface ShareProfileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  handle: string
  level: number
  streak: number
  squadName?: string | null
  bannerTheme?: BannerThemeId
}

export function ShareProfileDialog({
  open,
  onOpenChange,
  handle,
  level,
  streak,
  squadName,
  bannerTheme,
}: ShareProfileDialogProps) {
  const [copied, setCopied] = React.useState(false)
  const [exporting, setExporting] = React.useState<'share' | 'download' | null>(null)
  const timerRef = React.useRef<number | null>(null)

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const profileUrl = buildProfileLink(handle)
  const statLine = `Level ${level} · ${streak} day streak`

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(profileUrl)
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast(`Could not copy. Link: ${profileUrl}`)
    }
  }

  async function shareLink() {
    const result = await shareOrCopyLink({
      title: `@${handle} on StudentOS`,
      text: `Check out @${handle} on StudentOS (${statLine}).`,
      url: profileUrl,
    })
    if (result === 'copied') toast.success('Profile link copied.')
    else if (result === 'failed') toast(`Could not share. Link: ${profileUrl}`)
  }

  async function exportQr(mode: 'share' | 'download') {
    setExporting(mode)
    try {
      const blob = await renderQrCardPng({
        url: profileUrl,
        handle: `@${handle}`,
        subtitle: squadName ? `Member of ${squadName}` : 'StudentOS Member',
        statLine,
        footerText: profileUrl.replace(/^https?:\/\//, ''),
        badgeText: 'StudentOS Profile',
        bannerTheme,
      })
      const filename = `studentos-${handle}.png`
      if (mode === 'download') {
        downloadBlob(blob, filename)
        toast.success('QR pass saved.')
      } else {
        const outcome = await shareQrCardImage(
          blob,
          filename,
          `@${handle} on StudentOS`,
          `Scan to view @${handle} on StudentOS.`,
        )
        if (outcome === 'downloaded') {
          toast.success('QR pass saved (file sharing unavailable on this browser).')
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not export QR pass.')
    } finally {
      setExporting(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share @{handle}</DialogTitle>
          <DialogDescription>
            Handle and opt-in stats only — your real name and email are never included.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-2">
          <QrCodeSvg value={profileUrl} label={`QR code for @${handle}`} />
          <div className="w-full space-y-1 text-center">
            <p className="font-display text-lg font-semibold">@{handle}</p>
            <p className="text-muted-foreground text-xs">{statLine}</p>
            <p className="text-muted-foreground bg-muted truncate rounded-lg px-3 py-1.5 font-mono text-xs">
              {profileUrl}
            </p>
          </div>
          <div className="grid w-full grid-cols-2 gap-2">
            <Button type="button" variant="outline" onClick={() => void copyLink()}>
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied!' : 'Copy link'}
            </Button>
            <Button type="button" variant="outline" onClick={() => void shareLink()}>
              <Share2 /> Share link
            </Button>
            <Button
              type="button"
              disabled={exporting !== null}
              onClick={() => void exportQr('share')}
            >
              {exporting === 'share' ? <Loader2 className="animate-spin" /> : <ImageDown />}
              Share QR card
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={exporting !== null}
              onClick={() => void exportQr('download')}
            >
              {exporting === 'download' ? <Loader2 className="animate-spin" /> : <Download />}
              Save PNG
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
