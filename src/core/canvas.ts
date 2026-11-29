function getContext2D(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('无法获取 2D Canvas 渲染上下文')
  }
  return ctx
}

export function createCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w))
  canvas.height = Math.max(1, Math.round(h))
  return canvas
}

export function cloneCanvas(c: HTMLCanvasElement): HTMLCanvasElement {
  const copy = createCanvas(c.width, c.height)
  const ctx = getContext2D(copy)
  ctx.drawImage(c, 0, 0)
  return copy
}

export function canvasToImageData(c: HTMLCanvasElement): ImageData {
  const ctx = getContext2D(c)
  return ctx.getImageData(0, 0, c.width, c.height)
}

export function imageDataToCanvas(d: ImageData): HTMLCanvasElement {
  const canvas = createCanvas(d.width, d.height)
  const ctx = getContext2D(canvas)
  ctx.putImageData(d, 0, 0)
  return canvas
}

export function flattenCanvas(c: HTMLCanvasElement, background = '#ffffff'): HTMLCanvasElement {
  const flattened = createCanvas(c.width, c.height)
  const ctx = getContext2D(flattened)
  ctx.fillStyle = background
  ctx.fillRect(0, 0, flattened.width, flattened.height)
  ctx.drawImage(c, 0, 0)
  return flattened
}
