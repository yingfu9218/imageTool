import type { CV, Mat } from '@techstark/opencv-js'
import { cloneCanvas, createCanvas } from './canvas'

export type InpaintMethod = 'telea' | 'ns'

export interface InpaintOptions {
  radius: number
  method: InpaintMethod
}

export interface BoundingBox {
  x: number
  y: number
  width: number
  height: number
}

const OPENCV_LOAD_TIMEOUT_MS = 60_000
const LARGE_IMAGE_PIXELS = 4_000_000

interface RuntimeInitTarget {
  Mat?: unknown
  onRuntimeInitialized?: (() => void) | null
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'then' in value &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

function hasMatConstructor(value: unknown): value is CV {
  return (
    typeof value === 'object' &&
    value !== null &&
    'Mat' in value &&
    typeof (value as RuntimeInitTarget).Mat === 'function'
  )
}

let cvPromise: Promise<CV> | null = null
let cvLoaded = false

export function isOpenCvLoaded(): boolean {
  return cvLoaded
}

async function resolveOpenCvModule(): Promise<CV> {
  const imported: unknown = await import('@techstark/opencv-js')
  const candidate: unknown =
    typeof imported === 'object' &&
    imported !== null &&
    'default' in imported &&
    (imported as { default?: unknown }).default !== undefined
      ? (imported as { default: unknown }).default
      : imported

  // Shape 1: Promise / thenable
  if (isThenable(candidate)) {
    const resolved = await candidate
    if (hasMatConstructor(resolved)) {
      return resolved
    }
    throw new Error('OpenCV 初始化失败：未获取到有效模块')
  }

  // Shape 2: Already initialized module with Mat
  if (hasMatConstructor(candidate)) {
    return candidate
  }

  // Shape 3: Emscripten module awaiting onRuntimeInitialized
  if (typeof candidate === 'object' && candidate !== null) {
    const moduleObj = candidate as RuntimeInitTarget
    await new Promise<void>((resolve) => {
      const prev = moduleObj.onRuntimeInitialized
      moduleObj.onRuntimeInitialized = () => {
        if (typeof prev === 'function') {
          prev()
        }
        resolve()
      }
    })
    if (hasMatConstructor(candidate)) {
      return candidate
    }
  }

  throw new Error('OpenCV 初始化失败：无法识别的模块格式')
}

export function loadOpenCv(): Promise<CV> {
  if (cvPromise) {
    return cvPromise
  }

  const pending = new Promise<CV>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      cvPromise = null
      reject(new Error('加载 OpenCV 超时（60 秒），请检查环境或刷新页面后重试'))
    }, OPENCV_LOAD_TIMEOUT_MS)

    resolveOpenCvModule().then(
      (cv) => {
        globalThis.clearTimeout(timer)
        cvLoaded = true
        resolve(cv)
      },
      (err: unknown) => {
        globalThis.clearTimeout(timer)
        cvPromise = null
        reject(err instanceof Error ? err : new Error('加载 OpenCV 失败'))
      },
    )
  })

  cvPromise = pending
  return pending
}

export function maskBoundingBox(maskImageData: ImageData): BoundingBox | null {
  const { width, height, data } = maskImageData
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4
    for (let x = 0; x < width; x++) {
      const alpha = data[rowOffset + x * 4 + 3] ?? 0
      if (alpha > 0) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  }
}

function safeDelete(mat: Mat | null): void {
  if (mat && !mat.isDeleted()) {
    mat.delete()
  }
}

function inpaintPatch(
  cv: CV,
  workSrc: HTMLCanvasElement,
  workMask: HTMLCanvasElement,
  opts: InpaintOptions,
): HTMLCanvasElement {
  const w = workSrc.width
  const h = workSrc.height

  const maskCtx = workMask.getContext('2d')
  if (!maskCtx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }
  const maskImageData = maskCtx.getImageData(0, 0, w, h)
  const maskBytes = new Uint8Array(w * h)
  const rawMask = maskImageData.data
  for (let i = 0; i < maskBytes.length; i++) {
    maskBytes[i] = (rawMask[i * 4 + 3] ?? 0) > 0 ? 255 : 0
  }

  let srcRgba: Mat | null = null
  let srcRgb: Mat | null = null
  let maskMat: Mat | null = null
  let kernel: Mat | null = null
  let dilatedMask: Mat | null = null
  let dstRgb: Mat | null = null
  let dstRgba: Mat | null = null

  try {
    srcRgba = cv.imread(workSrc)
    srcRgb = new cv.Mat()
    cv.cvtColor(srcRgba, srcRgb, cv.COLOR_RGBA2RGB)

    maskMat = cv.matFromArray(h, w, cv.CV_8UC1, maskBytes)
    // Dilate mask by 2 px (5x5 structuring element = 2px radius)
    kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(5, 5))
    dilatedMask = new cv.Mat()
    cv.dilate(maskMat, dilatedMask, kernel)

    dstRgb = new cv.Mat()
    const radius = Math.max(1, opts.radius)
    const methodFlag = opts.method === 'ns' ? Number(cv.INPAINT_NS) : Number(cv.INPAINT_TELEA)
    cv.inpaint(srcRgb, dilatedMask, dstRgb, radius, methodFlag)

    dstRgba = new cv.Mat()
    cv.cvtColor(dstRgb, dstRgba, cv.COLOR_RGB2RGBA)

    // Preserve original alpha channel
    const srcPixels = srcRgba.data
    const dstPixels = dstRgba.data
    const len = Math.min(srcPixels.length, dstPixels.length)
    for (let i = 3; i < len; i += 4) {
      dstPixels[i] = srcPixels[i]!
    }

    const out = createCanvas(w, h)
    cv.imshow(out, dstRgba)
    return out
  } finally {
    safeDelete(dstRgba)
    safeDelete(dstRgb)
    safeDelete(dilatedMask)
    safeDelete(kernel)
    safeDelete(maskMat)
    safeDelete(srcRgb)
    safeDelete(srcRgba)
  }
}

export async function inpaint(
  src: HTMLCanvasElement,
  mask: HTMLCanvasElement,
  opts: InpaintOptions,
): Promise<HTMLCanvasElement> {
  // Ensure mask matches src dimensions
  let alignedMask = mask
  if (mask.width !== src.width || mask.height !== src.height) {
    alignedMask = createCanvas(src.width, src.height)
    const mCtx = alignedMask.getContext('2d')
    if (!mCtx) {
      throw new Error('无法获取 2D Canvas 渲染上下文')
    }
    mCtx.drawImage(mask, 0, 0, src.width, src.height)
  }

  const maskCtx = alignedMask.getContext('2d')
  if (!maskCtx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }
  const fullMaskData = maskCtx.getImageData(0, 0, alignedMask.width, alignedMask.height)
  const bbox = maskBoundingBox(fullMaskData)
  if (!bbox) {
    return cloneCanvas(src)
  }

  const cv = await loadOpenCv()

  if (src.width * src.height > LARGE_IMAGE_PIXELS) {
    const pad = Math.max(32, Math.ceil(opts.radius * 4))
    const rx = Math.max(0, bbox.x - pad)
    const ry = Math.max(0, bbox.y - pad)
    const right = Math.min(src.width, bbox.x + bbox.width + pad)
    const bottom = Math.min(src.height, bbox.y + bbox.height + pad)
    const rw = Math.max(1, right - rx)
    const rh = Math.max(1, bottom - ry)

    const subSrc = createCanvas(rw, rh)
    const subSrcCtx = subSrc.getContext('2d')
    const subMask = createCanvas(rw, rh)
    const subMaskCtx = subMask.getContext('2d')
    if (!subSrcCtx || !subMaskCtx) {
      throw new Error('无法获取 2D Canvas 渲染上下文')
    }

    subSrcCtx.drawImage(src, rx, ry, rw, rh, 0, 0, rw, rh)
    subMaskCtx.drawImage(alignedMask, rx, ry, rw, rh, 0, 0, rw, rh)

    const repairedPatch = inpaintPatch(cv, subSrc, subMask, opts)
    const out = cloneCanvas(src)
    const outCtx = out.getContext('2d')
    if (!outCtx) {
      throw new Error('无法获取 2D Canvas 渲染上下文')
    }
    outCtx.clearRect(rx, ry, rw, rh)
    outCtx.drawImage(repairedPatch, rx, ry)
    return out
  }

  return inpaintPatch(cv, src, alignedMask, opts)
}
