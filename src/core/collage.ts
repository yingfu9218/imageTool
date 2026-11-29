import { createCanvas } from './canvas'

export const MAX_COLLAGE_SIDE = 16384

export type CollageMode = 'horizontal' | 'vertical' | 'grid' | 'template'
export type CollageTemplate = '2-lr' | '3-l1r2' | '4-grid' | '9-grid'

export interface CollageImageSize {
  w: number
  h: number
}

export interface CollageLayoutOptions {
  mode: CollageMode
  /** 2-4 for grid mode */
  columns?: number
  template?: CollageTemplate
  /** Gap between cells in px (0-50) */
  gap: number
  /** Outer margin in px */
  padding: number
  /** Horizontal: match heights; Vertical: match widths */
  unifySize: boolean
  /** Cell width for grid & template modes (default 600) */
  cellWidth: number
}

export interface CollageCell {
  x: number
  y: number
  w: number
  h: number
  index: number
}

export interface CollageLayout {
  width: number
  height: number
  cells: CollageCell[]
  scaledDown: boolean
}

export interface RenderCollageOptions {
  background: string
  borderRadius: number
}

function clampNonNegative(val: number): number {
  if (!Number.isFinite(val)) return 0
  return Math.max(0, Math.round(val))
}

function clampMin1(val: number): number {
  if (!Number.isFinite(val)) return 1
  return Math.max(1, Math.round(val))
}

function applySizeCap(
  width: number,
  height: number,
  cells: CollageCell[],
): CollageLayout {
  const safeW = clampMin1(width)
  const safeH = clampMin1(height)
  const maxDim = Math.max(safeW, safeH)

  if (maxDim <= MAX_COLLAGE_SIDE) {
    return {
      width: safeW,
      height: safeH,
      cells,
      scaledDown: false,
    }
  }

  const scale = MAX_COLLAGE_SIDE / maxDim
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
    cells: cells.map((cell) => ({
      index: cell.index,
      x: cell.x * scale,
      y: cell.y * scale,
      w: Math.max(1, cell.w * scale),
      h: Math.max(1, cell.h * scale),
    })),
    scaledDown: true,
  }
}

export function computeLayout(
  images: CollageImageSize[],
  opts: CollageLayoutOptions,
): CollageLayout {
  if (images.length === 0) {
    return { width: 1, height: 1, cells: [], scaledDown: false }
  }

  const safeImages = images.map((img) => ({
    w: clampMin1(img.w),
    h: clampMin1(img.h),
  }))

  const gap = clampNonNegative(opts.gap)
  const padding = clampNonNegative(opts.padding)
  const cellWidth = clampMin1(opts.cellWidth || 600)

  if (opts.mode === 'horizontal') {
    const cells: CollageCell[] = []
    const targetH = opts.unifySize
      ? Math.min(...safeImages.map((img) => img.h))
      : Math.max(...safeImages.map((img) => img.h))

    let cursorX = padding
    for (let i = 0; i < safeImages.length; i++) {
      const img = safeImages[i]!
      const w = opts.unifySize ? clampMin1(img.w * (targetH / img.h)) : img.w
      const h = opts.unifySize ? targetH : img.h
      const y = padding + (targetH - h) / 2
      cells.push({ x: cursorX, y, w, h, index: i })
      cursorX += w + (i < safeImages.length - 1 ? gap : 0)
    }

    const totalW = cursorX + padding
    const totalH = padding * 2 + targetH
    return applySizeCap(totalW, totalH, cells)
  }

  if (opts.mode === 'vertical') {
    const cells: CollageCell[] = []
    const targetW = opts.unifySize
      ? Math.min(...safeImages.map((img) => img.w))
      : Math.max(...safeImages.map((img) => img.w))

    let cursorY = padding
    for (let i = 0; i < safeImages.length; i++) {
      const img = safeImages[i]!
      const w = opts.unifySize ? targetW : img.w
      const h = opts.unifySize ? clampMin1(img.h * (targetW / img.w)) : img.h
      const x = padding + (targetW - w) / 2
      cells.push({ x, y: cursorY, w, h, index: i })
      cursorY += h + (i < safeImages.length - 1 ? gap : 0)
    }

    const totalW = padding * 2 + targetW
    const totalH = cursorY + padding
    return applySizeCap(totalW, totalH, cells)
  }

  if (opts.mode === 'grid') {
    const cols = Math.min(4, Math.max(2, Math.round(opts.columns ?? 2)))
    const rows = Math.ceil(safeImages.length / cols)
    const cells: CollageCell[] = safeImages.map((_, i) => {
      const col = i % cols
      const row = Math.floor(i / cols)
      return {
        x: padding + col * (cellWidth + gap),
        y: padding + row * (cellWidth + gap),
        w: cellWidth,
        h: cellWidth,
        index: i,
      }
    })
    const totalW = padding * 2 + cols * cellWidth + (cols - 1) * gap
    const totalH = padding * 2 + rows * cellWidth + (rows - 1) * gap
    return applySizeCap(totalW, totalH, cells)
  }

  // Template mode
  const template = opts.template ?? '4-grid'
  let templateCells: CollageCell[] = []
  let totalW = padding * 2 + cellWidth
  let totalH = padding * 2 + cellWidth

  if (template === '2-lr') {
    templateCells = [
      { x: padding, y: padding, w: cellWidth, h: cellWidth, index: 0 },
      { x: padding + cellWidth + gap, y: padding, w: cellWidth, h: cellWidth, index: 1 },
    ]
    totalW = padding * 2 + cellWidth * 2 + gap
    totalH = padding * 2 + cellWidth
  } else if (template === '3-l1r2') {
    const fullH = cellWidth * 2 + gap
    templateCells = [
      { x: padding, y: padding, w: cellWidth, h: fullH, index: 0 },
      { x: padding + cellWidth + gap, y: padding, w: cellWidth, h: cellWidth, index: 1 },
      {
        x: padding + cellWidth + gap,
        y: padding + cellWidth + gap,
        w: cellWidth,
        h: cellWidth,
        index: 2,
      },
    ]
    totalW = padding * 2 + cellWidth * 2 + gap
    totalH = padding * 2 + fullH
  } else if (template === '4-grid') {
    for (let i = 0; i < 4; i++) {
      const col = i % 2
      const row = Math.floor(i / 2)
      templateCells.push({
        x: padding + col * (cellWidth + gap),
        y: padding + row * (cellWidth + gap),
        w: cellWidth,
        h: cellWidth,
        index: i,
      })
    }
    totalW = padding * 2 + cellWidth * 2 + gap
    totalH = padding * 2 + cellWidth * 2 + gap
  } else {
    // 9-grid
    for (let i = 0; i < 9; i++) {
      const col = i % 3
      const row = Math.floor(i / 3)
      templateCells.push({
        x: padding + col * (cellWidth + gap),
        y: padding + row * (cellWidth + gap),
        w: cellWidth,
        h: cellWidth,
        index: i,
      })
    }
    totalW = padding * 2 + cellWidth * 3 + gap * 2
    totalH = padding * 2 + cellWidth * 3 + gap * 2
  }

  const activeCells = templateCells.filter((cell) => cell.index < safeImages.length)
  return applySizeCap(totalW, totalH, activeCells)
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  ctx.beginPath()
  if (r <= 0) {
    ctx.rect(x, y, w, h)
  } else {
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + w - r, y)
    ctx.arcTo(x + w, y, x + w, y + r, r)
    ctx.lineTo(x + w, y + h - r)
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
    ctx.lineTo(x + r, y + h)
    ctx.arcTo(x, y + h, x, y + h - r, r)
    ctx.lineTo(x, y + r)
    ctx.arcTo(x, y, x + r, y, r)
  }
  ctx.closePath()
}

export function renderCollage(
  canvases: HTMLCanvasElement[],
  layout: CollageLayout,
  opts: RenderCollageOptions,
): HTMLCanvasElement {
  const out = createCanvas(layout.width, layout.height)
  const ctx = out.getContext('2d')
  if (!ctx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }

  ctx.fillStyle = opts.background || '#ffffff'
  ctx.fillRect(0, 0, out.width, out.height)

  const radius = Math.max(0, opts.borderRadius)

  for (const cell of layout.cells) {
    const img = canvases[cell.index]
    if (!img || img.width <= 0 || img.height <= 0) continue

    ctx.save()
    traceRoundedRect(ctx, cell.x, cell.y, cell.w, cell.h, radius)
    ctx.clip()

    const scale = Math.max(cell.w / img.width, cell.h / img.height)
    const drawW = img.width * scale
    const drawH = img.height * scale
    const dx = cell.x + (cell.w - drawW) / 2
    const dy = cell.y + (cell.h - drawH) / 2

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, dx, dy, drawW, drawH)
    ctx.restore()
  }

  return out
}
