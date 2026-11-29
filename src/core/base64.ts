export type Base64Style = 'dataurl' | 'raw' | 'css' | 'html' | 'markdown'

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = ''
  for (let i = start; i < end && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i] ?? 0)
  }
  return out
}

export function sniffMime(bytes: Uint8Array): string {
  // PNG: 89 50 4E 47
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png'
  }

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }

  // GIF: GIF8
  if (bytes.length >= 4 && readAscii(bytes, 0, 4) === 'GIF8') {
    return 'image/gif'
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 12) === 'WEBP'
  ) {
    return 'image/webp'
  }

  // AVIF: ....ftypavif (or avis)
  if (bytes.length >= 12 && readAscii(bytes, 4, 8) === 'ftyp') {
    const brand = readAscii(bytes, 8, 12).toLowerCase()
    if (brand === 'avif' || brand === 'avis') {
      return 'image/avif'
    }
  }

  // BMP: BM
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp'
  }

  // SVG: decoded text starts with <svg or <?xml
  if (bytes.length >= 4) {
    const sample = bytes.subarray(0, Math.min(bytes.length, 256))
    const text = new TextDecoder('utf-8', { fatal: false }).decode(sample)
    const trimmed = text.replace(/^\uFEFF/, '').trimStart().toLowerCase()
    if (trimmed.startsWith('<svg') || trimmed.startsWith('<?xml')) {
      return 'image/svg+xml'
    }
  }

  return 'application/octet-stream'
}

export function extFromMime(mime: string): string {
  const lower = mime.toLowerCase().split(';')[0]?.trim() ?? ''
  switch (lower) {
    case 'image/png':
      return 'png'
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg'
    case 'image/gif':
      return 'gif'
    case 'image/webp':
      return 'webp'
    case 'image/avif':
      return 'avif'
    case 'image/bmp':
      return 'bmp'
    case 'image/svg+xml':
      return 'svg'
    case 'image/tiff':
      return 'tiff'
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
      return 'ico'
    default:
      return 'bin'
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('无法将图片转换为 Data URL'))
      }
    }
    reader.onerror = () => reject(new Error('读取图片为 Base64 失败'))
    reader.readAsDataURL(blob)
  })
}

function decodeBase64ToBytes(raw: string): Uint8Array {
  const cleaned = raw.replace(/\s+/g, '')
  if (!cleaned) {
    throw new Error('Base64 内容为空，请粘贴有效数据')
  }
  if (cleaned.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new Error('无效的 Base64 字符串，请检查是否包含非法字符或内容不完整')
  }
  if (cleaned.includes('=') && cleaned.length % 4 !== 0) {
    throw new Error('无效的 Base64 填充格式，请检查输入是否完整')
  }

  let binary: string
  try {
    binary = atob(cleaned)
  } catch {
    throw new Error('Base64 解码失败，请确认编码格式正确')
  }

  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function dataUrlToBlob(input: string): Blob {
  const trimmed = input.trim()
  if (!trimmed) {
    throw new Error('请输入 Base64 字符串或 Data URL')
  }

  if (/^data:/i.test(trimmed)) {
    const commaIdx = trimmed.indexOf(',')
    if (commaIdx === -1) {
      throw new Error('无效的 Data URL 格式，缺少逗号分隔符')
    }
    const header = trimmed.slice(5, commaIdx)
    const payload = trimmed.slice(commaIdx + 1)
    const parts = header
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)

    let declaredMime = ''
    let isBase64 = false
    for (const part of parts) {
      if (part.toLowerCase() === 'base64') {
        isBase64 = true
      } else if (!declaredMime && !part.includes('=')) {
        declaredMime = part
      }
    }

    let bytes: Uint8Array
    if (isBase64) {
      bytes = decodeBase64ToBytes(payload)
    } else {
      try {
        const decodedText = decodeURIComponent(payload)
        bytes = new TextEncoder().encode(decodedText)
      } catch {
        throw new Error('Data URL 内容解码失败，请检查编码是否有效')
      }
    }

    const mime = declaredMime || sniffMime(bytes)
    return new Blob([bytes.buffer as ArrayBuffer], { type: mime })
  }

  const bytes = decodeBase64ToBytes(trimmed)
  const mime = sniffMime(bytes)
  return new Blob([bytes.buffer as ArrayBuffer], { type: mime })
}

export function formatBase64(dataUrl: string, style: Base64Style): string {
  switch (style) {
    case 'dataurl':
      return dataUrl
    case 'raw': {
      const commaIdx = dataUrl.indexOf(',')
      if (/^data:/i.test(dataUrl) && commaIdx !== -1) {
        return dataUrl.slice(commaIdx + 1)
      }
      return dataUrl
    }
    case 'css':
      return `background-image: url("${dataUrl}");`
    case 'html':
      return `<img src="${dataUrl}" alt="" />`
    case 'markdown':
      return `![](${dataUrl})`
  }
}
