import * as React from 'react'
import { qrSvgPath } from '@/lib/qr-card'
import { cn } from '@/lib/utils'

interface QrCodeSvgProps {
  value: string
  label: string
  className?: string
}

/** Crisp inline SVG QR code with a white quiet zone for reliable phone scanning. */
export function QrCodeSvg({ value, label, className }: QrCodeSvgProps) {
  const { size, path } = React.useMemo(() => qrSvgPath(value), [value])
  const quietZone = 2
  const viewBoxSize = size + quietZone * 2

  return (
    <div
      className={cn(
        'inline-flex items-center justify-center rounded-xl border bg-white p-2.5 shadow-xs',
        className,
      )}
    >
      <svg
        role="img"
        aria-label={label}
        viewBox={`-${quietZone} -${quietZone} ${viewBoxSize} ${viewBoxSize}`}
        className="size-40 sm:size-44"
        shapeRendering="crispEdges"
      >
        <rect
          x={-quietZone}
          y={-quietZone}
          width={viewBoxSize}
          height={viewBoxSize}
          fill="#ffffff"
        />
        <path d={path} fill="#0f172a" />
      </svg>
    </div>
  )
}
