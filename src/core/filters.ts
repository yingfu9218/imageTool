import { createCanvas } from './canvas'

export interface Adjustments {
  brightness: number
  contrast: number
  saturation: number
  /** degrees */
  hue: number
  /** px */
  blur: number
  grayscale: number
  sepia: number
  invert: number
  /** 0-100 */
  sharpen: number
  /** 0-100 */
  vignette: number
}

export interface FilterPreset {
  name: string
  values: Partial<Adjustments>
}

export const DEFAULT_ADJUSTMENTS: Adjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  blur: 0,
  grayscale: 0,
  sepia: 0,
  invert: 0,
  sharpen: 0,
  vignette: 0,
}

export const PRESETS: FilterPreset[] = [
  { name: '原图', values: {} },
  { name: '黑白', values: { grayscale: 100, contrast: 112 } },
  {
    name: '怀旧',
    values: { sepia: 75, contrast: 95, brightness: 102, saturation: 85, vignette: 35 },
  },
  { name: '鲜艳', values: { saturation: 145, contrast: 112, brightness: 103 } },
  { name: '冷调', values: { hue: -15, saturation: 110, brightness: 102, contrast: 105 } },
  { name: '暖调', values: { sepia: 25, saturation: 118, brightness: 104, hue: -6 } },
  {
    name: '胶片',
    values: { contrast: 115, saturation: 88, sepia: 20, brightness: 98, vignette: 40 },
  },
  { name: '柔和', values: { brightness: 108, contrast: 88, saturation: 92 } },
  { name: '高对比', values: { contrast: 145, saturation: 115, sharpen: 25 } },
]

function makeImageData(data: Uint8ClampedArray, width: number, height: number): ImageData {
  if (typeof ImageData === 'function') {
    const safe = new Uint8ClampedArray(data.length)
    safe.set(data)
    return new ImageData(safe, width, height)
  }
  return {
    data,
    width,
    height,
    colorSpace: 'srgb',
  } as ImageData
}

function clampByte(v: number): number {
  if (v <= 0) return 0
  if (v >= 255) return 255
  return Math.round(v)
}

export function toCssFilter(adj: Adjustments): string {
  const parts: string[] = []
  if (adj.brightness !== 100) parts.push(`brightness(${adj.brightness}%)`)
  if (adj.contrast !== 100) parts.push(`contrast(${adj.contrast}%)`)
  if (adj.saturation !== 100) parts.push(`saturate(${adj.saturation}%)`)
  if (adj.hue !== 0) parts.push(`hue-rotate(${adj.hue}deg)`)
  if (adj.blur > 0) parts.push(`blur(${adj.blur}px)`)
  if (adj.grayscale > 0) parts.push(`grayscale(${adj.grayscale}%)`)
  if (adj.sepia > 0) parts.push(`sepia(${adj.sepia}%)`)
  if (adj.invert > 0) parts.push(`invert(${adj.invert}%)`)
  return parts.length > 0 ? parts.join(' ') : 'none'
}

export function convolve3x3(data: ImageData, kernel: number[]): ImageData {
  const { width, height } = data
  const src = data.data
  const out = new Uint8ClampedArray(src.length)

  const k0 = kernel[0] ?? 0
  const k1 = kernel[1] ?? 0
  const k2 = kernel[2] ?? 0
  const k3 = kernel[3] ?? 0
  const k4 = kernel[4] ?? 0
  const k5 = kernel[5] ?? 0
  const k6 = kernel[6] ?? 0
  const k7 = kernel[7] ?? 0
  const k8 = kernel[8] ?? 0

  for (let y = 0; y < height; y++) {
    const y0 = y > 0 ? y - 1 : 0
    const y1 = y
    const y2 = y < height - 1 ? y + 1 : height - 1

    const row0 = y0 * width
    const row1 = y1 * width
    const row2 = y2 * width

    for (let x = 0; x < width; x++) {
      const x0 = x > 0 ? x - 1 : 0
      const x1 = x
      const x2 = x < width - 1 ? x + 1 : width - 1

      const i00 = (row0 + x0) * 4
      const i01 = (row0 + x1) * 4
      const i02 = (row0 + x2) * 4
      const i10 = (row1 + x0) * 4
      const i11 = (row1 + x1) * 4
      const i12 = (row1 + x2) * 4
      const i20 = (row2 + x0) * 4
      const i21 = (row2 + x1) * 4
      const i22 = (row2 + x2) * 4

      const r =
        src[i00]! * k0 +
        src[i01]! * k1 +
        src[i02]! * k2 +
        src[i10]! * k3 +
        src[i11]! * k4 +
        src[i12]! * k5 +
        src[i20]! * k6 +
        src[i21]! * k7 +
        src[i22]! * k8

      const g =
        src[i00 + 1]! * k0 +
        src[i01 + 1]! * k1 +
        src[i02 + 1]! * k2 +
        src[i10 + 1]! * k3 +
        src[i11 + 1]! * k4 +
        src[i12 + 1]! * k5 +
        src[i20 + 1]! * k6 +
        src[i21 + 1]! * k7 +
        src[i22 + 1]! * k8

      const b =
        src[i00 + 2]! * k0 +
        src[i01 + 2]! * k1 +
        src[i02 + 2]! * k2 +
        src[i10 + 2]! * k3 +
        src[i11 + 2]! * k4 +
        src[i12 + 2]! * k5 +
        src[i20 + 2]! * k6 +
        src[i21 + 2]! * k7 +
        src[i22 + 2]! * k8

      out[i11] = clampByte(r)
      out[i11 + 1] = clampByte(g)
      out[i11 + 2] = clampByte(b)
      out[i11 + 3] = src[i11 + 3]!
    }
  }

  return makeImageData(out, width, height)
}

let cachedCanvasFilterSupport: boolean | null = null

function supportsCanvasFilter(): boolean {
  if (cachedCanvasFilterSupport !== null) {
    return cachedCanvasFilterSupport
  }
  try {
    const test = createCanvas(1, 1)
    const ctx = test.getContext('2d')
    if (!ctx || !('filter' in ctx)) {
      cachedCanvasFilterSupport = false
      return false
    }
    ctx.fillStyle = '#000000'
    ctx.filter = 'invert(100%)'
    ctx.fillRect(0, 0, 1, 1)
    const pixel = ctx.getImageData(0, 0, 1, 1).data
    cachedCanvasFilterSupport = (pixel[0] ?? 0) > 200
    return cachedCanvasFilterSupport
  } catch {
    cachedCanvasFilterSupport = false
    return false
  }
}

function applyManualColorAdjustments(data: ImageData, adj: Adjustments): void {
  const pixels = data.data
  const bFactor = adj.brightness / 100
  const cFactor = adj.contrast / 100
  const sFactor = adj.saturation / 100
  const grayAmt = Math.min(1, Math.max(0, adj.grayscale / 100))
  const sepiaAmt = Math.min(1, Math.max(0, adj.sepia / 100))
  const invertAmt = Math.min(1, Math.max(0, adj.invert / 100))

  const hasHue = adj.hue !== 0
  const hueRad = (adj.hue * Math.PI) / 180
  const cosH = Math.cos(hueRad)
  const sinH = Math.sin(hueRad)

  for (let i = 0; i < pixels.length; i += 4) {
    let r = pixels[i]!
    let g = pixels[i + 1]!
    let b = pixels[i + 2]!

    if (adj.brightness !== 100) {
      r *= bFactor
      g *= bFactor
      b *= bFactor
    }

    if (adj.contrast !== 100) {
      r = (r - 127.5) * cFactor + 127.5
      g = (g - 127.5) * cFactor + 127.5
      b = (b - 127.5) * cFactor + 127.5
    }

    if (adj.saturation !== 100) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
      r = lum + (r - lum) * sFactor
      g = lum + (g - lum) * sFactor
      b = lum + (b - lum) * sFactor
    }

    if (hasHue) {
      const nr =
        r * (0.213 + cosH * 0.787 - sinH * 0.213) +
        g * (0.715 - cosH * 0.715 - sinH * 0.715) +
        b * (0.072 - cosH * 0.072 + sinH * 0.928)
      const ng =
        r * (0.213 - cosH * 0.213 + sinH * 0.143) +
        g * (0.715 + cosH * 0.285 + sinH * 0.14) +
        b * (0.072 - cosH * 0.072 - sinH * 0.283)
      const nb =
        r * (0.213 - cosH * 0.213 - sinH * 0.787) +
        g * (0.715 - cosH * 0.715 + sinH * 0.715) +
        b * (0.072 + cosH * 0.928 + sinH * 0.072)
      r = nr
      g = ng
      b = nb
    }

    if (grayAmt > 0) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
      r = r * (1 - grayAmt) + lum * grayAmt
      g = g * (1 - grayAmt) + lum * grayAmt
      b = b * (1 - grayAmt) + lum * grayAmt
    }

    if (sepiaAmt > 0) {
      const sr = 0.393 * r + 0.769 * g + 0.189 * b
      const sg = 0.349 * r + 0.686 * g + 0.168 * b
      const sb = 0.272 * r + 0.534 * g + 0.131 * b
      r = r * (1 - sepiaAmt) + sr * sepiaAmt
      g = g * (1 - sepiaAmt) + sg * sepiaAmt
      b = b * (1 - sepiaAmt) + sb * sepiaAmt
    }

    if (invertAmt > 0) {
      r = r * (1 - invertAmt) + (255 - r) * invertAmt
      g = g * (1 - invertAmt) + (255 - g) * invertAmt
      b = b * (1 - invertAmt) + (255 - b) * invertAmt
    }

    pixels[i] = clampByte(r)
    pixels[i + 1] = clampByte(g)
    pixels[i + 2] = clampByte(b)
  }
}

function applyVignettePixels(data: ImageData, amount: number): void {
  const { width, height } = data
  const pixels = data.data
  const strength = Math.min(1, Math.max(0, amount / 100)) * 0.85
  if (strength <= 0) return

  const cx = width / 2
  const cy = height / 2
  const invCx = cx > 0 ? 1 / cx : 1
  const invCy = cy > 0 ? 1 / cy : 1
  const inner = 0.4
  const span = Math.SQRT2 - inner

  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5 - cy) * invCy
    const ny2 = ny * ny
    const rowOffset = y * width * 4
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5 - cx) * invCx
      const dist = Math.sqrt(nx * nx + ny2)
      if (dist <= inner) continue
      const t = Math.min(1, (dist - inner) / span)
      const factor = 1 - strength * t * t
      const idx = rowOffset + x * 4
      pixels[idx] = Math.round(pixels[idx]! * factor)
      pixels[idx + 1] = Math.round(pixels[idx + 1]! * factor)
      pixels[idx + 2] = Math.round(pixels[idx + 2]! * factor)
    }
  }
}

export function applyAdjustments(
  src: HTMLCanvasElement,
  adj: Adjustments,
): HTMLCanvasElement {
  const out = createCanvas(src.width, src.height)
  const ctx = out.getContext('2d')
  if (!ctx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }

  const filterStr = toCssFilter(adj)
  if (filterStr === 'none') {
    ctx.drawImage(src, 0, 0)
  } else if (supportsCanvasFilter()) {
    ctx.filter = filterStr
    ctx.drawImage(src, 0, 0)
    ctx.filter = 'none'
  } else {
    ctx.drawImage(src, 0, 0)
    let imgData = ctx.getImageData(0, 0, out.width, out.height)
    applyManualColorAdjustments(imgData, adj)
    if (adj.blur > 0) {
      const passes = Math.min(10, Math.max(1, Math.round(adj.blur / 2)))
      const boxKernel = [1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9]
      for (let i = 0; i < passes; i++) {
        imgData = convolve3x3(imgData, boxKernel)
      }
    }
    ctx.putImageData(imgData, 0, 0)
  }

  const needSharpen = adj.sharpen > 0
  const needVignette = adj.vignette > 0
  if (needSharpen || needVignette) {
    let imgData = ctx.getImageData(0, 0, out.width, out.height)
    if (needSharpen) {
      const s = (Math.min(100, Math.max(0, adj.sharpen)) / 100) * 0.8
      const sharpenKernel = [0, -s, 0, -s, 1 + 4 * s, -s, 0, -s, 0]
      imgData = convolve3x3(imgData, sharpenKernel)
    }
    if (needVignette) {
      applyVignettePixels(imgData, adj.vignette)
    }
    ctx.putImageData(imgData, 0, 0)
  }

  return out
}
