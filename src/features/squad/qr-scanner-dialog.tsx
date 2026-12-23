import { Camera, ImageUp, Loader2, QrCode, XCircle } from 'lucide-react'
import * as React from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { parseScannedInvite, type ParsedInvite } from '@/lib/squad-invites'

interface QrScannerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onScan: (invite: ParsedInvite) => void
  title?: string
  description?: string
}

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike

export function QrScannerDialog({
  open,
  onOpenChange,
  onScan,
  title = 'Scan QR code',
  description = 'Point your camera at a friend’s StudentOS profile QR or a squad invite QR, upload a QR image, or paste a link/code below.',
}: QrScannerDialogProps) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null)
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)
  const streamRef = React.useRef<MediaStream | null>(null)
  const rafRef = React.useRef<number | null>(null)
  const handledRef = React.useRef(false)
  const openRef = React.useRef(open)
  const inputId = React.useId()

  const [cameraActive, setCameraActive] = React.useState(false)
  const [cameraStarting, setCameraStarting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [manualValue, setManualValue] = React.useState('')
  const [decodingImage, setDecodingImage] = React.useState(false)

  const stopCamera = React.useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop()
      }
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setCameraActive(false)
    setCameraStarting(false)
  }, [])

  React.useEffect(() => {
    openRef.current = open
    if (!open) {
      stopCamera()
      setError(null)
      setManualValue('')
      handledRef.current = false
    }
    return () => {
      openRef.current = false
      stopCamera()
    }
  }, [open, stopCamera])

  const handleDecodedText = React.useCallback(
    (raw: string): boolean => {
      if (handledRef.current) return true
      const parsed = parseScannedInvite(raw)
      if (!parsed) {
        setError('That QR code is not a StudentOS profile link or squad invite.')
        return false
      }
      handledRef.current = true
      stopCamera()
      onOpenChange(false)
      onScan(parsed)
      return true
    },
    [onOpenChange, onScan, stopCamera],
  )

  async function startCamera() {
    setError(null)
    handledRef.current = false

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is not available on this device. Upload a QR image or paste the link below.')
      return
    }

    setCameraStarting(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      // Dialog may have closed while waiting for camera permission.
      if (!openRef.current) {
        for (const track of stream.getTracks()) {
          track.stop()
        }
        return
      }
      streamRef.current = stream
      const video = videoRef.current
      if (!video) {
        stopCamera()
        return
      }
      video.srcObject = stream
      await video.play()
      setCameraStarting(false)
      setCameraActive(true)

      const detectorCtor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
      const detector = detectorCtor ? new detectorCtor({ formats: ['qr_code'] }) : null
      const jsQrModule = detector ? null : await import('jsqr')
      const decodeJsQr = jsQrModule?.default ?? null

      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      let lastCheck = 0

      const tick = (ts: number) => {
        if (!streamRef.current || handledRef.current) return
        if (ts - lastCheck >= 220 && video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
          lastCheck = ts
          if (detector) {
            void detector
              .detect(video)
              .then((codes) => {
                const value = codes.find((code) => code.rawValue)?.rawValue
                if (value) handleDecodedText(value)
              })
              .catch(() => {
                // Ignore transient detection frame errors.
              })
          } else if (decodeJsQr && ctx && video.videoWidth > 0 && video.videoHeight > 0) {
            canvas.width = video.videoWidth
            canvas.height = video.videoHeight
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
            const result = decodeJsQr(imageData.data, imageData.width, imageData.height)
            if (result?.data) handleDecodedText(result.data)
          }
        }
        rafRef.current = window.requestAnimationFrame(tick)
      }

      rafRef.current = window.requestAnimationFrame(tick)
    } catch (err) {
      stopCamera()
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setError('Camera permission was blocked. Allow camera access or upload a QR image below.')
      } else {
        setError('Could not start the camera. Upload a QR image or paste the link below.')
      }
    }
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setError(null)
    setDecodingImage(true)
    try {
      const { default: jsQR } = await import('jsqr')
      const bitmapUrl = URL.createObjectURL(file)
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image()
          el.onload = () => resolve(el)
          el.onerror = () => reject(new Error('Could not read that image.'))
          el.src = bitmapUrl
        })

        const maxDim = 1024
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('Could not decode image.')

        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const result = jsQR(imageData.data, imageData.width, imageData.height)
        if (!result?.data) {
          setError('No QR code was found in that image. Try a clearer screenshot or crop closer.')
          return
        }
        handleDecodedText(result.data)
      } finally {
        URL.revokeObjectURL(bitmapUrl)
      }
    } catch {
      setError('Could not read that image file. Try a PNG or JPG screenshot of the QR code.')
    } finally {
      setDecodingImage(false)
    }
  }

  function submitManual(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    handleDecodedText(manualValue)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode aria-hidden className="text-primary size-5" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="bg-muted relative flex aspect-square max-h-64 w-full items-center justify-center overflow-hidden rounded-xl border">
            <video
              ref={videoRef}
              playsInline
              muted
              className={cameraActive ? 'size-full object-cover' : 'hidden'}
            />
            {cameraActive ? (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-6 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]"
              />
            ) : (
              <div className="flex flex-col items-center gap-3 px-6 text-center">
                <Camera aria-hidden className="text-muted-foreground size-10" />
                <p className="text-muted-foreground text-sm">
                  {cameraStarting ? 'Starting camera…' : 'Use your camera or upload a saved QR image.'}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {cameraActive ? (
              <Button type="button" variant="outline" className="flex-1" onClick={stopCamera}>
                <XCircle /> Stop camera
              </Button>
            ) : (
              <Button
                type="button"
                className="flex-1"
                disabled={cameraStarting}
                onClick={() => void startCamera()}
              >
                {cameraStarting ? <Loader2 className="animate-spin" /> : <Camera />}
                Start camera
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={decodingImage}
              onClick={() => fileInputRef.current?.click()}
            >
              {decodingImage ? <Loader2 className="animate-spin" /> : <ImageUp />}
              Upload QR image
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => void handleFileChange(event)}
              aria-label="Upload QR code image"
            />
          </div>

          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}

          <form onSubmit={submitManual} className="space-y-1.5 border-t pt-3">
            <Label htmlFor={inputId}>Or paste a link, @handle, or code</Label>
            <div className="flex gap-2">
              <Input
                id={inputId}
                value={manualValue}
                onChange={(event) => setManualValue(event.target.value)}
                placeholder="@zola_dev or ABCD-EFGH"
                autoComplete="off"
                spellCheck={false}
              />
              <Button type="submit" variant="outline" disabled={!manualValue.trim()}>
                Go
              </Button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  )
}
