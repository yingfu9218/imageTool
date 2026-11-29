export interface RgbColor {
  r: number
  g: number
  b: number
}

export interface HslColor {
  /** 0-360 */
  h: number
  /** 0-100 */
  s: number
  /** 0-100 */
  l: number
}

export interface DominantColor extends RgbColor {
  /** 0-1 share of opaque pixels */
  ratio: number
}

export type ColorFormat = 'hex' | 'rgb' | 'hsl'

function clampByte(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.min(255, Math.max(0, Math.round(v)))
}

export function rgbToHex(rgb: RgbColor): string {
  const r = clampByte(rgb.r).toString(16).padStart(2, '0')
  const g = clampByte(rgb.g).toString(16).padStart(2, '0')
  const b = clampByte(rgb.b).toString(16).padStart(2, '0')
  return `#${r}${g}${b}`.toUpperCase()
}

export function hexToRgb(hex: string): RgbColor | null {
  const cleaned = hex.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = Number.parseInt(cleaned[0]! + cleaned[0]!, 16)
    const g = Number.parseInt(cleaned[1]! + cleaned[1]!, 16)
    const b = Number.parseInt(cleaned[2]! + cleaned[2]!, 16)
    return { r, g, b }
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16)
    const g = Number.parseInt(cleaned.slice(2, 4), 16)
    const b = Number.parseInt(cleaned.slice(4, 6), 16)
    return { r, g, b }
  }
  return null
}

export function rgbToHsl(rgb: RgbColor): HslColor {
  const r = clampByte(rgb.r) / 255
  const g = clampByte(rgb.g) / 255
  const b = clampByte(rgb.b) / 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  const l = (max + min) / 2

  let h = 0
  let s = 0

  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1))
    if (max === r) {
      h = ((g - b) / delta) % 6
    } else if (max === g) {
      h = (b - r) / delta + 2
    } else {
      h = (r - g) / delta + 4
    }
    h *= 60
    if (h < 0) h += 360
  }

  return {
    h: Math.round(h) % 360,
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  }
}

export function formatColor(rgb: RgbColor, format: ColorFormat): string {
  const safe: RgbColor = {
    r: clampByte(rgb.r),
    g: clampByte(rgb.g),
    b: clampByte(rgb.b),
  }
  if (format === 'hex') {
    return rgbToHex(safe)
  }
  if (format === 'rgb') {
    return `rgb(${safe.r}, ${safe.g}, ${safe.b})`
  }
  const hsl = rgbToHsl(safe)
  return `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`
}

interface ColorBucket {
  /** Flat RGB triples: [r0, g0, b0, r1, g1, b1, ...] */
  pixels: number[]
  count: number
  minR: number
  maxR: number
  minG: number
  maxG: number
  minB: number
  maxB: number
  maxRange: number
  widestChannel: 0 | 1 | 2
}

function buildBucket(pixels: number[]): ColorBucket {
  const count = pixels.length / 3
  let minR = 255
  let maxR = 0
  let minG = 255
  let maxG = 0
  let minB = 255
  let maxB = 0

  for (let i = 0; i < pixels.length; i += 3) {
    const r = pixels[i]!
    const g = pixels[i + 1]!
    const b = pixels[i + 2]!
    if (r < minR) minR = r
    if (r > maxR) maxR = r
    if (g < minG) minG = g
    if (g > maxG) maxG = g
    if (b < minB) minB = b
    if (b > maxB) maxB = b
  }

  const rangeR = maxR - minR
  const rangeG = maxG - minG
  const rangeB = maxB - minB

  let widestChannel: 0 | 1 | 2 = 0
  let maxRange = rangeR
  if (rangeG > maxRange) {
    maxRange = rangeG
    widestChannel = 1
  }
  if (rangeB > maxRange) {
    maxRange = rangeB
    widestChannel = 2
  }

  return {
    pixels,
    count,
    minR,
    maxR,
    minG,
    maxG,
    minB,
    maxB,
    maxRange,
    widestChannel,
  }
}

function splitBucket(bucket: ColorBucket): [ColorBucket, ColorBucket] | null {
  if (bucket.count < 2 || bucket.maxRange <= 0) {
    return null
  }

  const ch = bucket.widestChannel
  const mid =
    ch === 0
      ? (bucket.minR + bucket.maxR) / 2
      : ch === 1
        ? (bucket.minG + bucket.maxG) / 2
        : (bucket.minB + bucket.maxB) / 2

  const left: number[] = []
  const right: number[] = []
  const data = bucket.pixels

  for (let i = 0; i < data.length; i += 3) {
    const val = data[i + ch]!
    if (val <= mid) {
      left.push(data[i]!, data[i + 1]!, data[i + 2]!)
    } else {
      right.push(data[i]!, data[i + 1]!, data[i + 2]!)
    }
  }

  if (left.length === 0 || right.length === 0) {
    return null
  }

  return [buildBucket(left), buildBucket(right)]
}

export function medianCut(pixels: Uint8ClampedArray, count: number): DominantColor[] {
  const targetCount = Math.max(0, Math.floor(count))
  if (targetCount === 0 || pixels.length < 4) {
    return []
  }

  const opaque: number[] = []
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3] ?? 0
    if (alpha < 128) continue
    opaque.push(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)
  }

  const totalPixels = opaque.length / 3
  if (totalPixels === 0) {
    return []
  }

  const buckets: ColorBucket[] = [buildBucket(opaque)]

  while (buckets.length < targetCount) {
    let bestIndex = -1
    let bestRange = 0
    let bestCount = 0

    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[i]!
      if (b.count < 2 || b.maxRange <= 0) continue
      if (b.maxRange > bestRange || (b.maxRange === bestRange && b.count > bestCount)) {
        bestRange = b.maxRange
        bestCount = b.count
        bestIndex = i
      }
    }

    if (bestIndex < 0) {
      break
    }

    const chosen = buckets[bestIndex]!
    const split = splitBucket(chosen)
    if (!split) {
      break
    }

    buckets.splice(bestIndex, 1, split[0], split[1])
  }

  const results: DominantColor[] = buckets.map((bucket) => {
    let sumR = 0
    let sumG = 0
    let sumB = 0
    const data = bucket.pixels
    for (let i = 0; i < data.length; i += 3) {
      sumR += data[i]!
      sumG += data[i + 1]!
      sumB += data[i + 2]!
    }
    return {
      r: Math.round(sumR / bucket.count),
      g: Math.round(sumG / bucket.count),
      b: Math.round(sumB / bucket.count),
      ratio: bucket.count / totalPixels,
    }
  })

  results.sort((a, b) => b.ratio - a.ratio)
  return results
}
