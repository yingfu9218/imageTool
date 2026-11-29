import { cloneCanvas } from './canvas'

export type WatermarkPosition =
  | 'tl'
  | 'tc'
  | 'tr'
  | 'ml'
  | 'mc'
  | 'mr'
  | 'bl'
  | 'bc'
  | 'br'

export interface TextWatermark {
  kind: 'text'
  text: string
  fontFamily: string
  /** Font size in px at image scale */
  fontSize: number
  color: string
  bold: boolean
  strokeColor?: string
  strokeWidth?: number
  shadow?: boolean
}

export interface ImageWatermark {
  kind: 'image'
  image: HTMLCanvasElement
  /** Width as fraction of target width, 0.02–1 */
  scale: number
}

export type Watermark = TextWatermark | ImageWatermark

export type WatermarkLayout = {
  /** 0-1 */
  opacity: number
  /** degrees */
  rotation: number
  /** px */
  margin: number
} & (
  | {
      mode: 'single'
      position: WatermarkPosition
      offsetX?: number
      offsetY?: number
    }
  | {
      mode: 'free'
      /** centre, 0-1 relative */
      x: number
      /** centre, 0-1 relative */
      y: number
    }
  | {
      mode: 'tile'
      gapX: number
      gapY: number
    }
)

export interface Point {
  x: number
  y: number
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

export function anchorPoint(
  imgW: number,
  imgH: number,
  markW: number,
  markH: number,
  position: WatermarkPosition,
  margin: number,
): Point {
  const vertical = position[0]
  const horizontal = position[1]

  let x: number
  if (horizontal === 'l') {
    x = margin
  } else if (horizontal === 'c') {
    x = (imgW - markW) / 2
  } else {
    x = imgW - markW - margin
  }

  let y: number
  if (vertical === 't') {
    y = margin
  } else if (vertical === 'm') {
    y = (imgH - markH) / 2
  } else {
    y = imgH - markH - margin
  }

  return { x, y }
}

interface PreparedMark {
  width: number
  height: number
  draw: (ctx: CanvasRenderingContext2D) => void
}

function prepareMark(
  ctx: CanvasRenderingContext2D,
  srcW: number,
  mark: Watermark,
): PreparedMark | null {
  if (mark.kind === 'text') {
    const lines = mark.text.split(/\r?\n/)
    if (lines.every((line) => line.length === 0)) {
      return null
    }
    const fontSize = Math.max(1, mark.fontSize)
    const weight = mark.bold ? 'bold' : 'normal'
    const font = `${weight} ${fontSize}px ${mark.fontFamily || 'sans-serif'}`
    const strokeWidth = mark.strokeColor ? Math.max(0, mark.strokeWidth ?? 0) : 0
    const lineHeight = fontSize * 1.25

    ctx.save()
    ctx.font = font
    let maxWidth = 0
    for (const line of lines) {
      const measured = ctx.measureText(line).width
      if (measured > maxWidth) {
        maxWidth = measured
      }
    }
    ctx.restore()

    const width = Math.max(1, Math.ceil(maxWidth + strokeWidth * 2))
    const height = Math.max(1, Math.ceil(lines.length * lineHeight + strokeWidth * 2))

    return {
      width,
      height,
      draw: (drawCtx: CanvasRenderingContext2D) => {
        drawCtx.font = font
        drawCtx.textAlign = 'center'
        drawCtx.textBaseline = 'middle'

        if (mark.shadow) {
          drawCtx.shadowColor = 'rgba(0, 0, 0, 0.45)'
          drawCtx.shadowBlur = Math.max(2, fontSize * 0.14)
          drawCtx.shadowOffsetX = Math.max(1, fontSize * 0.05)
          drawCtx.shadowOffsetY = Math.max(1, fontSize * 0.05)
        } else {
          drawCtx.shadowColor = 'transparent'
          drawCtx.shadowBlur = 0
          drawCtx.shadowOffsetX = 0
          drawCtx.shadowOffsetY = 0
        }

        const halfCount = (lines.length - 1) / 2
        if (mark.strokeColor && strokeWidth > 0) {
          drawCtx.strokeStyle = mark.strokeColor
          drawCtx.lineWidth = strokeWidth
          drawCtx.lineJoin = 'round'
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i] ?? ''
            if (!line) continue
            const y = (i - halfCount) * lineHeight
            drawCtx.strokeText(line, 0, y)
          }
        }

        drawCtx.fillStyle = mark.color
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? ''
          if (!line) continue
          const y = (i - halfCount) * lineHeight
          drawCtx.fillText(line, 0, y)
        }
      },
    }
  }

  const img = mark.image
  if (img.width <= 0 || img.height <= 0) {
    return null
  }
  const clampedScale = clamp(mark.scale, 0.02, 1)
  const width = Math.max(1, srcW * clampedScale)
  const height = Math.max(1, width * (img.height / img.width))

  return {
    width,
    height,
    draw: (drawCtx: CanvasRenderingContext2D) => {
      drawCtx.imageSmoothingEnabled = true
      drawCtx.imageSmoothingQuality = 'high'
      drawCtx.drawImage(img, -width / 2, -height / 2, width, height)
    },
  }
}

export function applyWatermark(
  src: HTMLCanvasElement,
  mark: Watermark,
  layout: WatermarkLayout,
): HTMLCanvasElement {
  const out = cloneCanvas(src)
  const ctx = out.getContext('2d')
  if (!ctx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }

  const opacity = clamp(layout.opacity, 0, 1)
  if (opacity <= 0) {
    return out
  }

  const prepared = prepareMark(ctx, out.width, mark)
  if (!prepared) {
    return out
  }

  const rad = (layout.rotation * Math.PI) / 180

  if (layout.mode === 'single') {
    const pt = anchorPoint(
      out.width,
      out.height,
      prepared.width,
      prepared.height,
      layout.position,
      layout.margin,
    )
    const cx = pt.x + prepared.width / 2 + (layout.offsetX ?? 0)
    const cy = pt.y + prepared.height / 2 + (layout.offsetY ?? 0)
    ctx.save()
    ctx.globalAlpha = opacity
    ctx.translate(cx, cy)
    ctx.rotate(rad)
    prepared.draw(ctx)
    ctx.restore()
    return out
  }

  if (layout.mode === 'free') {
    const cx = clamp(layout.x, 0, 1) * out.width
    const cy = clamp(layout.y, 0, 1) * out.height
    ctx.save()
    ctx.globalAlpha = opacity
    ctx.translate(cx, cy)
    ctx.rotate(rad)
    prepared.draw(ctx)
    ctx.restore()
    return out
  }

  // Tile mode: rotate the grid around canvas centre and cover the full diagonal
  const stepX = Math.max(4, prepared.width + Math.max(0, layout.gapX))
  const stepY = Math.max(4, prepared.height + Math.max(0, layout.gapY))
  const halfDiag = Math.hypot(out.width, out.height) / 2 + Math.max(prepared.width, prepared.height)
  const cols = Math.min(200, Math.ceil(halfDiag / stepX))
  const rows = Math.min(200, Math.ceil(halfDiag / stepY))

  ctx.save()
  ctx.globalAlpha = opacity
  ctx.translate(out.width / 2, out.height / 2)
  ctx.rotate(rad)

  for (let r = -rows; r <= rows; r++) {
    const y = r * stepY
    for (let c = -cols; c <= cols; c++) {
      const x = c * stepX
      ctx.save()
      ctx.translate(x, y)
      prepared.draw(ctx)
      ctx.restore()
    }
  }

  ctx.restore()
  return out
}
