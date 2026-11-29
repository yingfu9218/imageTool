import { canvasToImageData, flattenCanvas } from './canvas'
import type { EncodeOptions, OutputFormat } from './types'

export function mimeOf(format: OutputFormat): string {
  switch (format) {
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'webp':
      return 'image/webp'
    case 'avif':
      return 'image/avif'
  }
}

export function extOf(format: OutputFormat): string {
  switch (format) {
    case 'jpeg':
      return 'jpg'
    case 'png':
      return 'png'
    case 'webp':
      return 'webp'
    case 'avif':
      return 'avif'
  }
}

export function sourceFormatOf(mime: string, name = ''): OutputFormat {
  const lowerMime = mime.toLowerCase()
  if (lowerMime === 'image/jpeg' || lowerMime === 'image/jpg') {
    return 'jpeg'
  }
  if (lowerMime === 'image/png') {
    return 'png'
  }
  if (lowerMime === 'image/webp') {
    return 'webp'
  }
  if (lowerMime === 'image/avif') {
    return 'avif'
  }

  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'jpg' || ext === 'jpeg') {
    return 'jpeg'
  }
  if (ext === 'png') {
    return 'png'
  }
  if (ext === 'webp') {
    return 'webp'
  }
  if (ext === 'avif') {
    return 'avif'
  }

  return 'png'
}

function clampQuality01(quality: number | undefined): number {
  if (quality === undefined || !Number.isFinite(quality)) {
    return 0.85
  }
  return Math.min(1, Math.max(0, quality))
}

async function encodeWithJsquash(
  imageData: ImageData,
  format: OutputFormat,
  quality?: number,
): Promise<ArrayBuffer> {
  const q100 = Math.round(clampQuality01(quality) * 100)

  switch (format) {
    case 'jpeg': {
      const { encode } = await import('@jsquash/jpeg')
      return encode(imageData, { quality: q100 })
    }
    case 'webp': {
      const { encode } = await import('@jsquash/webp')
      return encode(imageData, { quality: q100 })
    }
    case 'avif': {
      const { encode } = await import('@jsquash/avif')
      return encode(imageData, { quality: q100 })
    }
    case 'png': {
      const { encode } = await import('@jsquash/png')
      let buf = await encode(imageData)
      if (quality === undefined) {
        try {
          const { optimise } = await import('@jsquash/oxipng')
          buf = await optimise(buf, { level: 2 })
        } catch {
          // Keep unoptimised PNG if oxipng fails
        }
      }
      return buf
    }
  }
}

function canvasToBlobFallback(
  canvas: HTMLCanvasElement,
  format: OutputFormat,
  quality?: number,
): Promise<Blob> {
  const mime = mimeOf(format)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.type !== mime) {
          reject(new Error(`当前浏览器不支持编码为 ${format.toUpperCase()}`))
          return
        }
        resolve(blob)
      },
      mime,
      quality,
    )
  })
}

const formatSupportCache = new Map<OutputFormat, Promise<boolean>>()

export function isFormatSupported(format: OutputFormat): Promise<boolean> {
  const cached = formatSupportCache.get(format)
  if (cached) {
    return cached
  }

  const probe = (async () => {
    try {
      const data = new Uint8ClampedArray(4)
      const sample =
        typeof ImageData === 'function'
          ? new ImageData(data, 1, 1)
          : ({ data, width: 1, height: 1, colorSpace: 'srgb' } as ImageData)
      const buf = await encodeWithJsquash(sample, format, format === 'png' ? 1 : 0.8)
      return buf.byteLength > 0
    } catch {
      return false
    }
  })()

  formatSupportCache.set(format, probe)
  return probe
}

export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  opts: EncodeOptions,
): Promise<Blob> {
  const { format, quality, background } = opts
  const mime = mimeOf(format)
  const targetCanvas =
    format === 'jpeg' ? flattenCanvas(canvas, background ?? '#ffffff') : canvas
  const imageData = canvasToImageData(targetCanvas)
  const q01 = clampQuality01(quality)

  try {
    const buf = await encodeWithJsquash(imageData, format, quality)
    return new Blob([buf], { type: mime })
  } catch {
    return canvasToBlobFallback(targetCanvas, format, format === 'png' ? undefined : q01)
  }
}
