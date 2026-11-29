import { saveAs } from 'file-saver'
import { loadImage } from './load'

export function downloadBlob(blob: Blob, filename: string): void {
  saveAs(blob, filename)
}

async function ensurePngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') {
    return blob
  }
  const canvas = await loadImage(blob)
  return new Promise((resolve, reject) => {
    canvas.toBlob((pngBlob) => {
      if (pngBlob) {
        resolve(pngBlob)
      } else {
        reject(new Error('无法将图片转换为 PNG 格式'))
      }
    }, 'image/png')
  })
}

export async function copyImageToClipboard(blob: Blob): Promise<void> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('当前浏览器不支持复制图片到剪贴板')
  }
  const pngBlob = await ensurePngBlob(blob)
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })])
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) {
    return '0 B'
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = n
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex++
  }
  if (unitIndex === 0) {
    return `${Math.round(value)} B`
  }
  return `${value.toFixed(2)} ${units[unitIndex]}`
}

export function replaceExt(name: string, ext: string): string {
  const cleanExt = ext.replace(/^\.+/, '')
  if (!cleanExt) {
    return name
  }
  const lastSlash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'))
  const lastDot = name.lastIndexOf('.')
  if (lastDot > lastSlash + 1) {
    return `${name.slice(0, lastDot)}.${cleanExt}`
  }
  return `${name}.${cleanExt}`
}
