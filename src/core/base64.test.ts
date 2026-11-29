import { describe, expect, it } from 'vitest'
import { dataUrlToBlob, formatBase64, sniffMime } from './base64'

function asciiBytes(text: string): Uint8Array {
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0))
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

describe('sniffMime', () => {
  it('detects PNG, JPEG, GIF, WebP, AVIF, BMP, and SVG magic bytes', () => {
    expect(sniffMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe('image/png')
    expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(sniffMime(asciiBytes('GIF89a'))).toBe('image/gif')
    expect(sniffMime(new Uint8Array([...asciiBytes('RIFF'), 0, 0, 0, 0, ...asciiBytes('WEBP')]))).toBe(
      'image/webp',
    )
    expect(
      sniffMime(new Uint8Array([0, 0, 0, 0x1c, ...asciiBytes('ftypavif')])),
    ).toBe('image/avif')
    expect(sniffMime(new Uint8Array([0x42, 0x4d, 0x00, 0x00]))).toBe('image/bmp')
    expect(sniffMime(asciiBytes('  <svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe(
      'image/svg+xml',
    )
    expect(sniffMime(asciiBytes('<?xml version="1.0"?><svg></svg>'))).toBe('image/svg+xml')
  })

  it('falls back to application/octet-stream for unknown data', () => {
    expect(sniffMime(new Uint8Array([0x01, 0x02, 0x03, 0x04]))).toBe('application/octet-stream')
    expect(sniffMime(new Uint8Array([]))).toBe('application/octet-stream')
  })
})

describe('dataUrlToBlob', () => {
  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const pngBase64 = bytesToBase64(pngHeader)

  it('round-trips a tiny PNG header from a full Data URL', async () => {
    const dataUrl = `data:image/png;base64,${pngBase64}`
    const blob = dataUrlToBlob(dataUrl)

    expect(blob.type).toBe('image/png')
    expect(blob.size).toBe(pngHeader.length)
    const decoded = new Uint8Array(await blob.arrayBuffer())
    expect(Array.from(decoded)).toEqual(Array.from(pngHeader))
  })

  it('accepts bare base64 with whitespace/newlines and sniffs MIME', async () => {
    const wrapped = `  ${pngBase64.slice(0, 4)}\n${pngBase64.slice(4)}  `
    const blob = dataUrlToBlob(wrapped)

    expect(blob.type).toBe('image/png')
    expect(blob.size).toBe(pngHeader.length)
    const decoded = new Uint8Array(await blob.arrayBuffer())
    expect(Array.from(decoded)).toEqual(Array.from(pngHeader))
  })

  it('throws a Chinese error for invalid base64 inputs', () => {
    expect(() => dataUrlToBlob('')).toThrow(/[\u4e00-\u9fa5]/)
    expect(() => dataUrlToBlob('not valid base64!!!')).toThrow(/[\u4e00-\u9fa5]/)
    expect(() => dataUrlToBlob('data:image/png;base64,@@@')).toThrow(/[\u4e00-\u9fa5]/)
    expect(() => dataUrlToBlob('data:image/png;base64')).toThrow(/[\u4e00-\u9fa5]/)
  })
})

describe('formatBase64', () => {
  const sample = 'data:image/png;base64,iVBORw0KGgo='

  it('formats dataUrl in all supported styles', () => {
    expect(formatBase64(sample, 'dataurl')).toBe(sample)
    expect(formatBase64(sample, 'raw')).toBe('iVBORw0KGgo=')
    expect(formatBase64(sample, 'css')).toBe(`background-image: url("${sample}");`)
    expect(formatBase64(sample, 'html')).toBe(`<img src="${sample}" alt="" />`)
    expect(formatBase64(sample, 'markdown')).toBe(`![](${sample})`)
  })
})
