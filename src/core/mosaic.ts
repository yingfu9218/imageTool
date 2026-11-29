import { cloneCanvas, createCanvas } from './canvas'

export type RGBA = [number, number, number, number]

export function averageBlock(
  data: ImageData,
  x: number,
  y: number,
  w: number,
  h: number,
): RGBA {
  const x0 = Math.max(0, Math.floor(x))
  const y0 = Math.max(0, Math.floor(y))
  const x1 = Math.min(data.width, Math.floor(x + w))
  const y1 = Math.min(data.height, Math.floor(y + h))

  if (x1 <= x0 || y1 <= y0) {
    return [0, 0, 0, 0]
  }

  const pixels = data.data
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let sumA = 0
  let count = 0

  for (let py = y0; py < y1; py++) {
    const rowOffset = py * data.width * 4
    for (let px = x0; px < x1; px++) {
      const idx = rowOffset + px * 4
      sumR += pixels[idx]!
      sumG += pixels[idx + 1]!
      sumB += pixels[idx + 2]!
      sumA += pixels[idx + 3]!
      count++
    }
  }

  if (count === 0) {
    return [0, 0, 0, 0]
  }

  return [
    Math.round(sumR / count),
    Math.round(sumG / count),
    Math.round(sumB / count),
    Math.round(sumA / count),
  ]
}

function getAlignedMaskData(mask: HTMLCanvasElement, width: number, height: number): ImageData {
  let target = mask
  if (mask.width !== width || mask.height !== height) {
    target = createCanvas(width, height)
    const ctx = target.getContext('2d')
    if (!ctx) {
      throw new Error('无法获取 2D Canvas 渲染上下文')
    }
    ctx.drawImage(mask, 0, 0, width, height)
  }
  const ctx = target.getContext('2d')
  if (!ctx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }
  return ctx.getImageData(0, 0, width, height)
}

export function pixelate(
  src: HTMLCanvasElement,
  mask: HTMLCanvasElement,
  blockSize: number,
): HTMLCanvasElement {
  const size = Math.max(2, Math.round(blockSize))
  const out = cloneCanvas(src)
  const ctx = out.getContext('2d')
  if (!ctx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }

  const width = out.width
  const height = out.height
  const srcData = ctx.getImageData(0, 0, width, height)
  const maskData = getAlignedMaskData(mask, width, height)
  const maskPixels = maskData.data
  const outPixels = srcData.data

  for (let by = 0; by < height; by += size) {
    const bh = Math.min(size, height - by)
    for (let bx = 0; bx < width; bx += size) {
      const bw = Math.min(size, width - bx)

      let intersects = false
      for (let py = by; py < by + bh && !intersects; py++) {
        const rowOffset = py * width * 4
        for (let px = bx; px < bx + bw; px++) {
          if ((maskPixels[rowOffset + px * 4 + 3] ?? 0) > 0) {
            intersects = true
            break
          }
        }
      }

      if (!intersects) continue

      const [r, g, b, a] = averageBlock(srcData, bx, by, bw, bh)
      for (let py = by; py < by + bh; py++) {
        const rowOffset = py * width * 4
        for (let px = bx; px < bx + bw; px++) {
          const idx = rowOffset + px * 4
          outPixels[idx] = r
          outPixels[idx + 1] = g
          outPixels[idx + 2] = b
          outPixels[idx + 3] = a
        }
      }
    }
  }

  ctx.putImageData(srcData, 0, 0)
  return out
}

export function blurRegion(
  src: HTMLCanvasElement,
  mask: HTMLCanvasElement,
  radius: number,
): HTMLCanvasElement {
  const safeRadius = Math.max(1, radius)
  const blurred = createCanvas(src.width, src.height)
  const blurCtx = blurred.getContext('2d')
  if (!blurCtx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }

  blurCtx.filter = `blur(${safeRadius}px)`
  blurCtx.drawImage(src, 0, 0)
  blurCtx.filter = 'none'

  blurCtx.globalCompositeOperation = 'destination-in'
  blurCtx.drawImage(mask, 0, 0, blurred.width, blurred.height)
  blurCtx.globalCompositeOperation = 'source-over'

  const out = cloneCanvas(src)
  const outCtx = out.getContext('2d')
  if (!outCtx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }
  outCtx.drawImage(blurred, 0, 0)
  return out
}
