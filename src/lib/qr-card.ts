import QRCode from 'qrcode'
import { getBannerTheme } from '@/lib/profile-social'
import type { BannerThemeId } from '@/types/models'

/**
 * Vector QR geometry for crisp inline `<svg>` rendering (no canvas required,
 * zero `dangerouslySetInnerHTML`, works identically in jsdom tests).
 */
export function qrSvgPath(value: string): { size: number; path: string } {
  const qr = QRCode.create(value, { errorCorrectionLevel: 'M' })
  const size = qr.modules.size
  const data = qr.modules.data
  const parts: string[] = []

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (data[row * size + col]) {
        parts.push(`M${col},${row}h1v1h-1z`)
      }
    }
  }

  return { size, path: parts.join('') }
}

export interface QrCardOptions {
  url: string
  handle: string
  subtitle: string
  statLine: string
  footerText: string
  badgeText?: string
  bannerTheme?: BannerThemeId
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + width - radius, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius)
  ctx.lineTo(x + width, y + height - radius)
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  ctx.lineTo(x + radius, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

/**
 * Renders a branded, handle-only PNG card (900×1140) suitable for sharing on
 * WhatsApp, Instagram, Telegram, or printing. Never includes real name or email.
 */
export async function renderQrCardPng(options: QrCardOptions): Promise<Blob> {
  const width = 900
  const height = 1140
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create canvas context to render QR card.')

  // Background gradient matched to the profile banner theme
  const [c1, c2, c3] = getBannerTheme(options.bannerTheme).qrColors
  const bg = ctx.createLinearGradient(0, 0, width, height)
  bg.addColorStop(0, c1)
  bg.addColorStop(0.55, c2)
  bg.addColorStop(1, c3)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  // Soft decorative glow
  const glow = ctx.createRadialGradient(width * 0.5, 480, 40, width * 0.5, 480, 420)
  glow.addColorStop(0, 'rgba(96, 165, 250, 0.25)')
  glow.addColorStop(1, 'rgba(15, 23, 42, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, width, height)

  // Brand header
  ctx.fillStyle = '#93c5fd'
  ctx.font = '700 26px system-ui, -apple-system, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('STUDENTOS', width / 2, 86)

  // Optional pill badge
  if (options.badgeText) {
    ctx.font = '600 22px system-ui, -apple-system, sans-serif'
    const textWidth = ctx.measureText(options.badgeText).width
    const pillW = textWidth + 48
    const pillH = 44
    drawRoundedRect(ctx, (width - pillW) / 2, 114, pillW, pillH, 22)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.fill()
    ctx.fillStyle = '#e2e8f0'
    ctx.fillText(options.badgeText, width / 2, 144)
  }

  // Handle & subtitle
  ctx.fillStyle = '#ffffff'
  ctx.font = '700 54px system-ui, -apple-system, sans-serif'
  ctx.fillText(options.handle, width / 2, 230)

  ctx.fillStyle = '#cbd5e1'
  ctx.font = '500 28px system-ui, -apple-system, sans-serif'
  ctx.fillText(options.subtitle, width / 2, 278)

  // White QR container
  const qrCardSize = 540
  const qrCardX = (width - qrCardSize) / 2
  const qrCardY = 330
  drawRoundedRect(ctx, qrCardX, qrCardY, qrCardSize, qrCardSize, 36)
  ctx.fillStyle = '#ffffff'
  ctx.fill()

  const qrDataUrl = await QRCode.toDataURL(options.url, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 472,
    color: { dark: '#0f172a', light: '#ffffff' },
  })

  await new Promise<void>((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      ctx.drawImage(img, qrCardX + 34, qrCardY + 34, 472, 472)
      resolve()
    }
    img.onerror = () => reject(new Error('Failed to draw QR code onto card image.'))
    img.src = qrDataUrl
  })

  // Stat line (level & streak)
  ctx.fillStyle = '#e2e8f0'
  ctx.font = '600 30px system-ui, -apple-system, sans-serif'
  ctx.fillText(options.statLine, width / 2, 946)

  // Footer link / code caption
  ctx.fillStyle = '#93c5fd'
  ctx.font = '600 26px ui-monospace, SFMono-Regular, monospace'
  ctx.fillText(options.footerText, width / 2, 1004)

  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)'
  ctx.font = '400 22px system-ui, -apple-system, sans-serif'
  ctx.fillText('Scan with StudentOS or your phone camera', width / 2, 1068)

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Browser could not export QR card image.'))
    }, 'image/png')
  })
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Shares a generated QR card PNG via Web Share Level 2 (`files`), falling back
 * to downloading the PNG when file sharing isn't available on the device.
 */
export async function shareQrCardImage(
  blob: Blob,
  filename: string,
  title: string,
  text: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (typeof File !== 'undefined' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const file = new File([blob], filename, { type: 'image/png' })
    const canShareFiles =
      typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false
    if (canShareFiles) {
      try {
        await navigator.share({ files: [file], title, text })
        return 'shared'
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return 'cancelled'
        }
      }
    }
  }

  downloadBlob(blob, filename)
  return 'downloaded'
}
