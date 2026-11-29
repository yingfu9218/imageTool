import { createCanvas } from './canvas'
import { loadImage } from './load'

export type RemoveBgModel = 'isnet_quint8' | 'isnet_fp16'

export interface RemoveBgOptions {
  model: RemoveBgModel
  onProgress?: (ratio: number, label: string) => void
}

export type BackgroundFill =
  | { type: 'transparent' }
  | { type: 'color'; color: string }
  | { type: 'image'; image: HTMLCanvasElement }

export type TouchUpMode = 'keep' | 'erase'

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0
  return Math.min(1, Math.max(0, val))
}

function hasWebGpu(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator
}

function createProgressAggregator(
  onProgress?: (ratio: number, label: string) => void,
): (key: string, current: number, total: number) => void {
  const fetchProgress = new Map<string, { current: number; total: number }>()
  let maxFetchRatio = 0
  let maxComputeRatio = 0

  return (key: string, current: number, total: number): void => {
    if (!onProgress) return

    if (key.startsWith('fetch:')) {
      const safeTotal = total > 0 ? total : Math.max(current, 1)
      const safeCurrent = Math.min(safeTotal, Math.max(0, current))
      fetchProgress.set(key, { current: safeCurrent, total: safeTotal })

      let sumCurrent = 0
      let sumTotal = 0
      for (const entry of fetchProgress.values()) {
        sumCurrent += entry.current
        sumTotal += entry.total
      }
      const rawRatio = sumTotal > 0 ? clamp01(sumCurrent / sumTotal) : 0
      maxFetchRatio = Math.max(maxFetchRatio, rawRatio)
      onProgress(maxFetchRatio, '下载模型…')
      return
    }

    const rawCompute = total > 0 ? clamp01(current / total) : 0
    maxComputeRatio = Math.max(maxComputeRatio, rawCompute)
    onProgress(maxComputeRatio, '推理中…')
  }
}

export async function removeBackground(
  input: Blob,
  opts: RemoveBgOptions,
): Promise<HTMLCanvasElement> {
  const mod = await import('@imgly/background-removal')
  const imglyRemoveBackground = mod.removeBackground ?? mod.default

  const runWithDevice = async (device: 'gpu' | 'cpu'): Promise<Blob> => {
    const progress = createProgressAggregator(opts.onProgress)
    return imglyRemoveBackground(input, {
      model: opts.model,
      device,
      output: {
        format: 'image/png',
      },
      progress,
    })
  }

  let resultBlob: Blob
  if (hasWebGpu()) {
    try {
      resultBlob = await runWithDevice('gpu')
    } catch {
      resultBlob = await runWithDevice('cpu')
    }
  } else {
    resultBlob = await runWithDevice('cpu')
  }

  opts.onProgress?.(1, '推理中…')
  return loadImage(resultBlob)
}

export function compositeBackground(
  fg: HTMLCanvasElement,
  bg: BackgroundFill,
): HTMLCanvasElement {
  const width = Math.max(1, fg.width)
  const height = Math.max(1, fg.height)
  const out = createCanvas(width, height)
  const ctx = out.getContext('2d')
  if (!ctx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }

  if (bg.type === 'color') {
    ctx.fillStyle = bg.color || '#ffffff'
    ctx.fillRect(0, 0, width, height)
  } else if (bg.type === 'image' && bg.image.width > 0 && bg.image.height > 0) {
    const scale = Math.max(width / bg.image.width, height / bg.image.height)
    const drawW = bg.image.width * scale
    const drawH = bg.image.height * scale
    const dx = (width - drawW) / 2
    const dy = (height - drawH) / 2
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bg.image, dx, dy, drawW, drawH)
  }

  ctx.drawImage(fg, 0, 0, width, height)
  return out
}

export function applyTouchUp(
  fg: HTMLCanvasElement,
  original: HTMLCanvasElement,
  mask: HTMLCanvasElement,
  mode: TouchUpMode,
): HTMLCanvasElement {
  const width = fg.width
  const height = fg.height
  const out = createCanvas(width, height)
  const outCtx = out.getContext('2d')
  const origCtx = original.getContext('2d')
  const maskCtx = mask.getContext('2d')

  if (!outCtx || !origCtx || !maskCtx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }

  outCtx.drawImage(fg, 0, 0)
  const fgData = outCtx.getImageData(0, 0, width, height)

  let origData: ImageData
  if (original.width === width && original.height === height) {
    origData = origCtx.getImageData(0, 0, width, height)
  } else {
    const scaledOrig = createCanvas(width, height)
    const sCtx = scaledOrig.getContext('2d')!
    sCtx.drawImage(original, 0, 0, width, height)
    origData = sCtx.getImageData(0, 0, width, height)
  }

  let maskData: ImageData
  if (mask.width === width && mask.height === height) {
    maskData = maskCtx.getImageData(0, 0, width, height)
  } else {
    const scaledMask = createCanvas(width, height)
    const mCtx = scaledMask.getContext('2d')!
    mCtx.drawImage(mask, 0, 0, width, height)
    maskData = mCtx.getImageData(0, 0, width, height)
  }

  const dst = fgData.data
  const src = origData.data
  const msk = maskData.data

  for (let i = 0; i < dst.length; i += 4) {
    const maskAlpha = msk[i + 3] ?? 0
    if (maskAlpha === 0) continue

    if (mode === 'keep') {
      const t = maskAlpha / 255
      const origA = src[i + 3] ?? 255
      const curA = dst[i + 3] ?? 0
      dst[i] = src[i]!
      dst[i + 1] = src[i + 1]!
      dst[i + 2] = src[i + 2]!
      dst[i + 3] = Math.round(curA + (origA - curA) * t)
    } else {
      const keepRatio = 1 - maskAlpha / 255
      const nextA = Math.round((dst[i + 3] ?? 0) * keepRatio)
      dst[i + 3] = nextA
      if (nextA === 0) {
        dst[i] = 0
        dst[i + 1] = 0
        dst[i + 2] = 0
      }
    }
  }

  outCtx.putImageData(fgData, 0, 0)
  return out
}
