import { cloneCanvas } from './canvas'
import { applyAdjustments, DEFAULT_ADJUSTMENTS, PRESETS } from './filters'
import { fitSize, flip, resize, rotate } from './transform'
import type { OutputFormat } from './types'
import {
  applyWatermark,
  type TextWatermark,
  type WatermarkLayout,
  type WatermarkPosition,
} from './watermark'

export type BatchResizeMode = 'max' | 'percent'

export interface BatchResizeStep {
  enabled: boolean
  mode: BatchResizeMode
  maxWidth?: number
  maxHeight?: number
  percent: number
  keepRatio: boolean
  onlyShrink: boolean
}

export interface BatchRotateStep {
  enabled: boolean
  degrees: 0 | 90 | 180 | 270
  flipH: boolean
  flipV: boolean
}

export interface BatchFilterStep {
  enabled: boolean
  presetName: string
}

export interface BatchWatermarkStep {
  enabled: boolean
  text: string
  color: string
  /** 0-1 */
  opacity: number
  /** Percentage of canvas width, e.g. 5 => 5% */
  sizePercent: number
  mode: 'single' | 'tile'
  position: WatermarkPosition
  rotation?: number
  margin?: number
  gapX?: number
  gapY?: number
}

export type BatchOutputFormat = 'original' | OutputFormat

export interface BatchOutputStep {
  format: BatchOutputFormat
  mode: 'quality' | 'target'
  /** 0-1 */
  quality: number
  /** Target size in KB */
  targetKB: number
  filenameTemplate: string
}

export interface BatchPipeline {
  resize: BatchResizeStep
  rotate: BatchRotateStep
  filter: BatchFilterStep
  watermark: BatchWatermarkStep
  output: BatchOutputStep
}

export interface FilenameVars {
  /** Base filename without extension */
  name: string
  /** 1-based file index */
  index: number
  /** Output width in px */
  w: number
  /** Output height in px */
  h: number
  /** Output extension without leading dot */
  ext: string
}

const INVALID_FILENAME_CHARS = /[/\\:*?"<>|\x00-\x1f]/g

export function createDefaultPipeline(): BatchPipeline {
  return {
    resize: {
      enabled: false,
      mode: 'max',
      maxWidth: 1920,
      maxHeight: 1920,
      percent: 50,
      keepRatio: true,
      onlyShrink: true,
    },
    rotate: {
      enabled: false,
      degrees: 0,
      flipH: false,
      flipV: false,
    },
    filter: {
      enabled: false,
      presetName: '原图',
    },
    watermark: {
      enabled: false,
      text: '示例水印',
      color: 'rgba(255, 255, 255, 0.9)',
      opacity: 0.6,
      sizePercent: 4,
      mode: 'single',
      position: 'br',
      rotation: 0,
      margin: 24,
      gapX: 80,
      gapY: 80,
    },
    output: {
      format: 'original',
      mode: 'quality',
      quality: 0.85,
      targetKB: 200,
      filenameTemplate: '{name}',
    },
  }
}

export function stripExtension(filename: string): string {
  const lastSlash = Math.max(filename.lastIndexOf('/'), filename.lastIndexOf('\\'))
  const base = lastSlash >= 0 ? filename.slice(lastSlash + 1) : filename
  const lastDot = base.lastIndexOf('.')
  if (lastDot > 0) {
    return base.slice(0, lastDot)
  }
  return base || 'image'
}

function sanitizeSegment(raw: string): string {
  return raw.replace(INVALID_FILENAME_CHARS, '_').trim()
}

export function renderFilename(template: string, vars: FilenameVars): string {
  const rawTemplate = template.trim() || '{name}'
  const cleanExt = sanitizeSegment(vars.ext.replace(/^\.+/, ''))
  const cleanName = sanitizeSegment(vars.name) || 'image'
  const hasExtToken = rawTemplate.includes('{ext}')

  const replaced = rawTemplate
    .replaceAll('{name}', cleanName)
    .replaceAll('{index}', String(vars.index))
    .replaceAll('{w}', String(Math.round(vars.w)))
    .replaceAll('{h}', String(Math.round(vars.h)))
    .replaceAll('{ext}', cleanExt)

  let sanitized = sanitizeSegment(replaced)
  // Avoid leading dots or empty names
  sanitized = sanitized.replace(/^\.+/, '').trim()
  if (!sanitized) {
    sanitized = 'image'
  }

  if (!hasExtToken && cleanExt) {
    return `${sanitized}.${cleanExt}`
  }

  return sanitized
}

export function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name)
    return name
  }

  const dotIdx = name.lastIndexOf('.')
  const hasExt = dotIdx > 0
  const stem = hasExt ? name.slice(0, dotIdx) : name
  const ext = hasExt ? name.slice(dotIdx) : ''

  let counter = 1
  let candidate = `${stem}(${counter})${ext}`
  while (used.has(candidate)) {
    counter++
    candidate = `${stem}(${counter})${ext}`
  }
  used.add(candidate)
  return candidate
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0
  canvas.height = 0
}

export function runPipeline(
  canvas: HTMLCanvasElement,
  pipeline: BatchPipeline,
): HTMLCanvasElement {
  let current = cloneCanvas(canvas)

  // 1. 缩放 (Resize)
  if (pipeline.resize.enabled) {
    const step = pipeline.resize
    const srcW = current.width
    const srcH = current.height
    const fitOpts =
      step.mode === 'percent'
        ? { percent: Math.max(1, step.percent), keepRatio: true }
        : {
            width: step.maxWidth && step.maxWidth > 0 ? step.maxWidth : undefined,
            height: step.maxHeight && step.maxHeight > 0 ? step.maxHeight : undefined,
            keepRatio: step.keepRatio,
          }

    const target = fitSize(srcW, srcH, fitOpts)
    const shouldSkipUpscale =
      step.onlyShrink && (target.width > srcW || target.height > srcH)
    const dimensionsChanged = target.width !== srcW || target.height !== srcH

    if (!shouldSkipUpscale && dimensionsChanged) {
      const next = resize(current, target.width, target.height)
      releaseCanvas(current)
      current = next
    }
  }

  // 2. 旋转 / 翻转 (Rotate & Flip)
  if (pipeline.rotate.enabled) {
    const step = pipeline.rotate
    if (step.degrees !== 0) {
      const next = rotate(current, step.degrees)
      releaseCanvas(current)
      current = next
    }
    if (step.flipH || step.flipV) {
      const next = flip(current, step.flipH, step.flipV)
      releaseCanvas(current)
      current = next
    }
  }

  // 3. 滤镜 (Filter preset)
  if (pipeline.filter.enabled) {
    const preset = PRESETS.find((p) => p.name === pipeline.filter.presetName)
    if (preset && Object.keys(preset.values).length > 0) {
      const next = applyAdjustments(current, {
        ...DEFAULT_ADJUSTMENTS,
        ...preset.values,
      })
      releaseCanvas(current)
      current = next
    }
  }

  // 4. 水印 (Text watermark)
  if (pipeline.watermark.enabled && pipeline.watermark.text.trim().length > 0) {
    const wm = pipeline.watermark
    const sizePct = Math.min(30, Math.max(1, wm.sizePercent))
    const fontSize = Math.max(10, Math.round((current.width * sizePct) / 100))
    const mark: TextWatermark = {
      kind: 'text',
      text: wm.text,
      fontFamily: 'sans-serif',
      fontSize,
      color: wm.color || 'rgba(255, 255, 255, 0.9)',
      bold: false,
      shadow: true,
    }
    const baseMargin = wm.margin ?? Math.max(12, Math.round(Math.min(current.width, current.height) * 0.03))
    const defaultGap = Math.max(40, Math.round(current.width * 0.08))
    const layout: WatermarkLayout =
      wm.mode === 'tile'
        ? {
            mode: 'tile',
            opacity: Math.min(1, Math.max(0, wm.opacity)),
            rotation: wm.rotation ?? -30,
            margin: baseMargin,
            gapX: wm.gapX ?? defaultGap,
            gapY: wm.gapY ?? defaultGap,
          }
        : {
            mode: 'single',
            position: wm.position,
            opacity: Math.min(1, Math.max(0, wm.opacity)),
            rotation: wm.rotation ?? 0,
            margin: baseMargin,
          }

    const next = applyWatermark(current, mark, layout)
    releaseCanvas(current)
    current = next
  }

  return current
}
