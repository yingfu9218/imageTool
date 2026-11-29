import { cloneCanvas, createCanvas } from './canvas'

export interface ResizeOptions {
  smoothing?: 'high' | 'pixelated'
}

export interface FitSizeOptions {
  width?: number
  height?: number
  percent?: number
  keepRatio: boolean
}

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export interface CropOptions {
  circle?: boolean
}

export interface Dimensions {
  width: number
  height: number
}

function getContext2D(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }
  return ctx
}

function clampMin1(value: number): number {
  if (!Number.isFinite(value)) {
    return 1
  }
  return Math.max(1, Math.round(value))
}

export function fitSize(srcW: number, srcH: number, opts: FitSizeOptions): Dimensions {
  const safeW = clampMin1(srcW)
  const safeH = clampMin1(srcH)

  if (opts.percent !== undefined && Number.isFinite(opts.percent)) {
    const scale = Math.max(0, opts.percent) / 100
    return {
      width: clampMin1(safeW * scale),
      height: clampMin1(safeH * scale),
    }
  }

  const hasW = opts.width !== undefined && Number.isFinite(opts.width)
  const hasH = opts.height !== undefined && Number.isFinite(opts.height)

  if (hasW && hasH) {
    const targetW = clampMin1(opts.width!)
    const targetH = clampMin1(opts.height!)
    if (!opts.keepRatio) {
      return { width: targetW, height: targetH }
    }
    const scale = Math.min(targetW / safeW, targetH / safeH)
    return {
      width: clampMin1(safeW * scale),
      height: clampMin1(safeH * scale),
    }
  }

  if (hasW) {
    const targetW = clampMin1(opts.width!)
    if (!opts.keepRatio) {
      return { width: targetW, height: safeH }
    }
    return {
      width: targetW,
      height: clampMin1((targetW / safeW) * safeH),
    }
  }

  if (hasH) {
    const targetH = clampMin1(opts.height!)
    if (!opts.keepRatio) {
      return { width: safeW, height: targetH }
    }
    return {
      width: clampMin1((targetH / safeH) * safeW),
      height: targetH,
    }
  }

  return { width: safeW, height: safeH }
}

export function resize(
  src: HTMLCanvasElement,
  width: number,
  height: number,
  opts?: ResizeOptions,
): HTMLCanvasElement {
  const targetW = clampMin1(width)
  const targetH = clampMin1(height)
  const smoothing = opts?.smoothing ?? 'high'

  if (smoothing === 'pixelated') {
    const out = createCanvas(targetW, targetH)
    const ctx = getContext2D(out)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(src, 0, 0, targetW, targetH)
    return out
  }

  let current: HTMLCanvasElement = src
  while (current.width > targetW * 2 || current.height > targetH * 2) {
    const nextW =
      current.width > targetW * 2
        ? Math.max(targetW, Math.round(current.width / 2))
        : current.width
    const nextH =
      current.height > targetH * 2
        ? Math.max(targetH, Math.round(current.height / 2))
        : current.height
    const step = createCanvas(nextW, nextH)
    const stepCtx = getContext2D(step)
    stepCtx.imageSmoothingEnabled = true
    stepCtx.imageSmoothingQuality = 'high'
    stepCtx.drawImage(current, 0, 0, nextW, nextH)
    current = step
  }

  const out = createCanvas(targetW, targetH)
  const outCtx = getContext2D(out)
  outCtx.imageSmoothingEnabled = true
  outCtx.imageSmoothingQuality = 'high'
  outCtx.drawImage(current, 0, 0, targetW, targetH)
  return out
}

function normalizeDegrees(degrees: number): number {
  if (!Number.isFinite(degrees)) {
    return 0
  }
  const norm = ((degrees % 360) + 360) % 360
  return norm === 360 ? 0 : norm
}

export function rotatedBounds(w: number, h: number, degrees: number): Dimensions {
  const safeW = clampMin1(w)
  const safeH = clampMin1(h)
  const norm = normalizeDegrees(degrees)

  if (norm === 0 || norm === 180) {
    return { width: safeW, height: safeH }
  }
  if (norm === 90 || norm === 270) {
    return { width: safeH, height: safeW }
  }

  const rad = (norm * Math.PI) / 180
  const cos = Math.abs(Math.cos(rad))
  const sin = Math.abs(Math.sin(rad))

  return {
    width: Math.max(1, Math.ceil(safeW * cos + safeH * sin)),
    height: Math.max(1, Math.ceil(safeW * sin + safeH * cos)),
  }
}

export function rotate(src: HTMLCanvasElement, degrees: number): HTMLCanvasElement {
  const norm = normalizeDegrees(degrees)

  if (norm === 0) {
    return cloneCanvas(src)
  }

  if (norm === 90) {
    const out = createCanvas(src.height, src.width)
    const ctx = getContext2D(out)
    ctx.translate(out.width, 0)
    ctx.rotate(Math.PI / 2)
    ctx.drawImage(src, 0, 0)
    return out
  }

  if (norm === 180) {
    const out = createCanvas(src.width, src.height)
    const ctx = getContext2D(out)
    ctx.translate(out.width, out.height)
    ctx.rotate(Math.PI)
    ctx.drawImage(src, 0, 0)
    return out
  }

  if (norm === 270) {
    const out = createCanvas(src.height, src.width)
    const ctx = getContext2D(out)
    ctx.translate(0, out.height)
    ctx.rotate((3 * Math.PI) / 2)
    ctx.drawImage(src, 0, 0)
    return out
  }

  const { width, height } = rotatedBounds(src.width, src.height, norm)
  const out = createCanvas(width, height)
  const ctx = getContext2D(out)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(out.width / 2, out.height / 2)
  ctx.rotate((norm * Math.PI) / 180)
  ctx.drawImage(src, -src.width / 2, -src.height / 2)
  return out
}

export function flip(
  src: HTMLCanvasElement,
  horizontal: boolean,
  vertical: boolean,
): HTMLCanvasElement {
  const out = createCanvas(src.width, src.height)
  const ctx = getContext2D(out)
  ctx.translate(horizontal ? out.width : 0, vertical ? out.height : 0)
  ctx.scale(horizontal ? -1 : 1, vertical ? -1 : 1)
  ctx.drawImage(src, 0, 0)
  return out
}

export function crop(
  src: HTMLCanvasElement,
  rect: CropRect,
  opts?: CropOptions,
): HTMLCanvasElement {
  const x0 = Math.max(0, Math.min(src.width - 1, Math.round(rect.x)))
  const y0 = Math.max(0, Math.min(src.height - 1, Math.round(rect.y)))
  const rawRight = Math.round(rect.x + rect.width)
  const rawBottom = Math.round(rect.y + rect.height)
  const x1 = Math.max(x0 + 1, Math.min(src.width, rawRight))
  const y1 = Math.max(y0 + 1, Math.min(src.height, rawBottom))
  const sw = Math.max(1, x1 - x0)
  const sh = Math.max(1, y1 - y0)

  const out = createCanvas(sw, sh)
  const ctx = getContext2D(out)

  if (opts?.circle) {
    ctx.save()
    ctx.beginPath()
    ctx.ellipse(sw / 2, sh / 2, sw / 2, sh / 2, 0, 0, Math.PI * 2)
    ctx.closePath()
    ctx.clip()
    ctx.drawImage(src, x0, y0, sw, sh, 0, 0, sw, sh)
    ctx.restore()
  } else {
    ctx.drawImage(src, x0, y0, sw, sh, 0, 0, sw, sh)
  }

  return out
}
