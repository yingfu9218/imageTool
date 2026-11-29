import { encodeCanvas } from './encode'

export type LossyFormat = 'jpeg' | 'webp' | 'avif'

export interface QualitySearchOptions {
  minQ?: number
  maxQ?: number
  maxIter?: number
}

export interface QualitySearchResult {
  quality: number
  size: number
  reachedTarget: boolean
}

export interface CompressTargetResult {
  blob: Blob
  quality: number
  reachedTarget: boolean
}

export async function binarySearchQuality(
  encodeFn: (q: number) => Promise<number>,
  target: number,
  opts?: QualitySearchOptions,
): Promise<QualitySearchResult> {
  const rawMin = opts?.minQ ?? 0.01
  const rawMax = opts?.maxQ ?? 1
  const minQ = Math.max(0, Math.min(1, Math.min(rawMin, rawMax)))
  const maxQ = Math.max(0, Math.min(1, Math.max(rawMin, rawMax)))
  const maxIter = Math.max(0, Math.floor(opts?.maxIter ?? 8))

  const maxSize = await encodeFn(maxQ)
  if (maxSize <= target) {
    return { quality: maxQ, size: maxSize, reachedTarget: true }
  }

  if (minQ === maxQ) {
    return { quality: minQ, size: maxSize, reachedTarget: false }
  }

  const minSize = await encodeFn(minQ)
  if (minSize > target) {
    return { quality: minQ, size: minSize, reachedTarget: false }
  }

  let lo = minQ
  let hi = maxQ
  let bestQuality = minQ
  let bestSize = minSize

  for (let i = 0; i < maxIter; i++) {
    const mid = (lo + hi) / 2
    const size = await encodeFn(mid)
    if (size <= target) {
      if (mid >= bestQuality) {
        bestQuality = mid
        bestSize = size
      }
      lo = mid
    } else {
      hi = mid
    }
  }

  return {
    quality: bestQuality,
    size: bestSize,
    reachedTarget: true,
  }
}

export async function compressToTarget(
  canvas: HTMLCanvasElement,
  format: LossyFormat,
  targetBytes: number,
  opts?: QualitySearchOptions,
): Promise<CompressTargetResult> {
  const blobCache = new Map<number, Blob>()

  const result = await binarySearchQuality(
    async (q) => {
      const blob = await encodeCanvas(canvas, { format, quality: q })
      blobCache.set(q, blob)
      return blob.size
    },
    targetBytes,
    opts,
  )

  const blob =
    blobCache.get(result.quality) ??
    (await encodeCanvas(canvas, { format, quality: result.quality }))

  return {
    blob,
    quality: result.quality,
    reachedTarget: result.reachedTarget,
  }
}
