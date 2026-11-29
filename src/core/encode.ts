import * as Comlink from 'comlink'
import type { EncodeWorkerApi } from '../workers/encode.worker'
import { canvasToImageData, createCanvas, flattenCanvas } from './canvas'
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

const ENCODE_WORKER_TIMEOUT_MS = 120_000
const SUPPORT_WORKER_TIMEOUT_MS = 10_000

let workerInstance: Worker | null = null
let workerProxy: Comlink.Remote<EncodeWorkerApi> | null = null
let workerInitFailed = false
const inFlightRejects = new Set<(reason: Error) => void>()

function failEncodeWorker(reason: Error): void {
  workerInitFailed = true
  const proxy = workerProxy
  const worker = workerInstance
  workerProxy = null
  workerInstance = null

  if (proxy) {
    try {
      proxy[Comlink.releaseProxy]()
    } catch {
      // Ignore proxy release errors
    }
  }

  if (worker) {
    try {
      worker.terminate()
    } catch {
      // Ignore worker termination errors
    }
  }

  if (inFlightRejects.size > 0) {
    const pending = Array.from(inFlightRejects)
    inFlightRejects.clear()
    for (const rejectCall of pending) {
      rejectCall(reason)
    }
  }
}

function getEncodeWorker(): Comlink.Remote<EncodeWorkerApi> | null {
  if (workerInitFailed) {
    return null
  }
  if (workerProxy) {
    return workerProxy
  }
  if (typeof Worker === 'undefined') {
    workerInitFailed = true
    return null
  }
  try {
    const worker = new Worker(new URL('../workers/encode.worker.ts', import.meta.url), {
      type: 'module',
    })
    worker.addEventListener('error', (event: ErrorEvent) => {
      failEncodeWorker(new Error(event.message || '编码 Worker 加载或运行失败'))
    })
    worker.addEventListener('messageerror', () => {
      failEncodeWorker(new Error('编码 Worker 消息反序列化失败'))
    })
    workerInstance = worker
    workerProxy = Comlink.wrap<EncodeWorkerApi>(worker)
    return workerProxy
  } catch {
    workerInitFailed = true
    return null
  }
}

function runWorkerCall<T>(
  worker: Comlink.Remote<EncodeWorkerApi>,
  timeoutMs: number,
  invoke: (proxy: Comlink.Remote<EncodeWorkerApi>) => Promise<T>,
): Promise<T> {
  if (workerInitFailed) {
    return Promise.reject(new Error('编码 Worker 不可用'))
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false

    const cleanup = (): void => {
      inFlightRejects.delete(onAbort)
      globalThis.clearTimeout(timer)
    }

    const finishResolve = (value: T): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }

    const finishReject = (reason: Error): void => {
      if (settled) return
      settled = true
      cleanup()
      reject(reason)
    }

    const onAbort = (reason: Error): void => {
      finishReject(reason)
    }

    inFlightRejects.add(onAbort)

    const timer = globalThis.setTimeout(() => {
      failEncodeWorker(new Error('编码 Worker 响应超时'))
    }, timeoutMs)

    Promise.resolve()
      .then(() => invoke(worker))
      .then(
        (result) => {
          finishResolve(result)
        },
        (err: unknown) => {
          const error = err instanceof Error ? err : new Error('编码 Worker 执行失败')
          failEncodeWorker(error)
          finishReject(error)
        },
      )
  })
}

function copyImageDataForTransfer(source: ImageData): {
  imageData: ImageData
  buffer: ArrayBuffer
} {
  const copy = new Uint8ClampedArray(source.data.length)
  copy.set(source.data)
  const imageData =
    typeof ImageData === 'function'
      ? new ImageData(copy, source.width, source.height)
      : ({
          data: copy,
          width: source.width,
          height: source.height,
          colorSpace: 'srgb',
        } as ImageData)
  return { imageData, buffer: copy.buffer }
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

async function probeCanvasToBlobSupport(format: OutputFormat): Promise<boolean> {
  if (typeof document === 'undefined') {
    return false
  }
  const sample = createCanvas(1, 1)
  try {
    await canvasToBlobFallback(sample, format, format === 'png' ? undefined : 0.8)
    return true
  } catch {
    return false
  } finally {
    sample.width = 0
    sample.height = 0
  }
}

const formatSupportCache = new Map<OutputFormat, Promise<boolean>>()

export function isFormatSupported(format: OutputFormat): Promise<boolean> {
  const cached = formatSupportCache.get(format)
  if (cached) {
    return cached
  }

  const probe = (async () => {
    const worker = getEncodeWorker()
    if (worker) {
      try {
        if (
          await runWorkerCall(worker, SUPPORT_WORKER_TIMEOUT_MS, (proxy) =>
            proxy.isSupported(format),
          )
        ) {
          return true
        }
      } catch {
        // Fall through to in-thread jsquash check
      }
    }

    try {
      const { isJsquashSupported } = await import('./jsquash')
      if (await isJsquashSupported(format)) {
        return true
      }
    } catch {
      // Fall through to canvas.toBlob check
    }

    return probeCanvasToBlobSupport(format)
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
  const q01 = clampQuality01(quality)

  try {
    const imageData = canvasToImageData(targetCanvas)

    const worker = getEncodeWorker()
    if (worker) {
      try {
        const { imageData: copied, buffer } = copyImageDataForTransfer(imageData)
        const buf = await runWorkerCall(worker, ENCODE_WORKER_TIMEOUT_MS, (proxy) =>
          proxy.encode(Comlink.transfer(copied, [buffer]), opts),
        )
        return new Blob([buf], { type: mime })
      } catch {
        // Fall back to in-thread jsquash
      }
    }

    try {
      const { encodeWithJsquash } = await import('./jsquash')
      const buf = await encodeWithJsquash(imageData, opts)
      return new Blob([buf], { type: mime })
    } catch {
      // Fall back to canvas.toBlob
    }

    return await canvasToBlobFallback(targetCanvas, format, format === 'png' ? undefined : q01)
  } finally {
    if (targetCanvas !== canvas) {
      targetCanvas.width = 0
      targetCanvas.height = 0
    }
  }
}
