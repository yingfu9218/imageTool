import { createCanvas, imageDataToCanvas } from './canvas'
import type { ImageInfo } from './types'

const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'mif1',
  'msf1',
])

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = ''
  for (let i = start; i < end && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i] ?? 0)
  }
  return out
}

function getFileName(blob: Blob): string {
  return blob instanceof File ? blob.name : ''
}

export function isHeic(blob: Blob, header: Uint8Array): boolean {
  if (/^image\/hei[cf](-sequence)?$/i.test(blob.type)) {
    return true
  }
  if (/\.hei[cf]$/i.test(getFileName(blob))) {
    return true
  }
  if (header.length >= 12 && readAscii(header, 4, 8) === 'ftyp') {
    const brand = readAscii(header, 8, 12).toLowerCase()
    return HEIC_BRANDS.has(brand)
  }
  return false
}

export function isTiff(blob: Blob, header: Uint8Array): boolean {
  if (/^image\/tiff?$/i.test(blob.type)) {
    return true
  }
  if (/\.tiff?$/i.test(getFileName(blob))) {
    return true
  }
  if (header.length >= 4) {
    const isLittleEndian =
      header[0] === 0x49 && header[1] === 0x49 && header[2] === 0x2a && header[3] === 0x00
    const isBigEndian =
      header[0] === 0x4d && header[1] === 0x4d && header[2] === 0x00 && header[3] === 0x2a
    return isLittleEndian || isBigEndian
  }
  return false
}

function isSvg(blob: Blob): boolean {
  return /^image\/svg\+xml/i.test(blob.type) || /\.svg$/i.test(getFileName(blob))
}

function loadViaImageElement(url: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => {
      const width = img.naturalWidth || img.width || 300
      const height = img.naturalHeight || img.height || 150
      const canvas = createCanvas(width, height)
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('无法获取 2D Canvas 渲染上下文'))
        return
      }
      ctx.drawImage(img, 0, 0, width, height)
      resolve(canvas)
    }
    img.onerror = () => reject(new Error('图片加载失败，请确认文件格式有效'))
    img.src = url
  })
}

async function decodeStandardBlob(blob: Blob): Promise<HTMLCanvasElement> {
  if (!isSvg(blob) && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob)
      try {
        const canvas = createCanvas(bitmap.width, bitmap.height)
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          throw new Error('无法获取 2D Canvas 渲染上下文')
        }
        ctx.drawImage(bitmap, 0, 0)
        return canvas
      } finally {
        bitmap.close()
      }
    } catch {
      // Fall back to <img> decoding below
    }
  }

  const url = URL.createObjectURL(blob)
  try {
    return await loadViaImageElement(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function decodeHeicBlob(blob: Blob): Promise<HTMLCanvasElement> {
  const mod = await import('heic2any')
  const heic2any = mod.default
  const result = await heic2any({
    blob,
    toType: 'image/png',
  })
  const pngBlob = Array.isArray(result) ? result[0] : result
  if (!pngBlob) {
    throw new Error('HEIC 转换失败：未输出图像数据')
  }
  return decodeStandardBlob(pngBlob)
}

async function decodeTiffBlob(blob: Blob): Promise<HTMLCanvasElement> {
  const mod = await import('utif')
  const UTIF = mod.default ?? mod
  const buffer = await blob.arrayBuffer()
  const ifds = UTIF.decode(buffer)
  const firstIfd = ifds[0]
  if (!firstIfd) {
    throw new Error('TIFF 解码失败：未找到有效图像帧')
  }

  const candidates = firstIfd.subIFD ? [...ifds, ...firstIfd.subIFD] : ifds
  let page = firstIfd
  let maxArea = 0
  for (const ifd of candidates) {
    const w = ifd.t256?.[0] ?? 0
    const h = ifd.t257?.[0] ?? 0
    if (w * h > maxArea) {
      maxArea = w * h
      page = ifd
    }
  }

  UTIF.decodeImage(buffer, page, ifds)
  const rgba = UTIF.toRGBA8(page)
  const pixels = new Uint8ClampedArray(rgba.length)
  pixels.set(rgba)
  const imageData = new ImageData(pixels, page.width, page.height)
  return imageDataToCanvas(imageData)
}

async function loadImageFromBlob(blob: Blob): Promise<HTMLCanvasElement> {
  const headerBuffer = await blob.slice(0, 16).arrayBuffer()
  const header = new Uint8Array(headerBuffer)

  if (isHeic(blob, header)) {
    return decodeHeicBlob(blob)
  }
  if (isTiff(blob, header)) {
    return decodeTiffBlob(blob)
  }
  return decodeStandardBlob(blob)
}

export async function loadImage(src: File | Blob | string): Promise<HTMLCanvasElement> {
  if (typeof src === 'string') {
    const looksSpecial =
      /^data:image\/(hei[cf]|tiff?)/i.test(src) || /\.(hei[cf]|tiff?)(\?.*)?$/i.test(src)
    if (looksSpecial) {
      const response = await fetch(src)
      if (!response.ok) {
        throw new Error(`图片获取失败（状态码 ${response.status}）`)
      }
      const blob = await response.blob()
      return loadImageFromBlob(blob)
    }
    return loadViaImageElement(src)
  }
  return loadImageFromBlob(src)
}

function inferMimeFromName(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'webp':
      return 'image/webp'
    case 'avif':
      return 'image/avif'
    case 'gif':
      return 'image/gif'
    case 'svg':
      return 'image/svg+xml'
    case 'heic':
      return 'image/heic'
    case 'heif':
      return 'image/heif'
    case 'tif':
    case 'tiff':
      return 'image/tiff'
    default:
      return 'application/octet-stream'
  }
}

export function getImageInfo(file: File, canvas: HTMLCanvasElement): ImageInfo {
  return {
    name: file.name,
    size: file.size,
    type: file.type || inferMimeFromName(file.name),
    width: canvas.width,
    height: canvas.height,
  }
}
