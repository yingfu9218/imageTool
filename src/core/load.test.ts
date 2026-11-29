import { describe, expect, it } from 'vitest'
import { isHeic, isTiff } from './load'

function asciiBytes(text: string): Uint8Array {
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0))
}

describe('isHeic', () => {
  it('detects HEIC/HEIF by magic bytes', () => {
    const emptyBlob = new Blob([])
    const ftypHeic = new Uint8Array([0x00, 0x00, 0x00, 0x18, ...asciiBytes('ftypheic')])
    const ftypMif1 = new Uint8Array([0x00, 0x00, 0x00, 0x18, ...asciiBytes('ftypmif1')])
    const ftypHeix = new Uint8Array([0x00, 0x00, 0x00, 0x18, ...asciiBytes('ftypheix')])

    expect(isHeic(emptyBlob, ftypHeic)).toBe(true)
    expect(isHeic(emptyBlob, ftypMif1)).toBe(true)
    expect(isHeic(emptyBlob, ftypHeix)).toBe(true)
  })

  it('detects HEIC/HEIF by MIME type or file extension', () => {
    const emptyHeader = new Uint8Array(0)
    expect(isHeic(new Blob([], { type: 'image/heic' }), emptyHeader)).toBe(true)
    expect(isHeic(new Blob([], { type: 'image/heif' }), emptyHeader)).toBe(true)
    expect(isHeic(new File([], 'photo.HEIC'), emptyHeader)).toBe(true)
    expect(isHeic(new File([], 'photo.heif'), emptyHeader)).toBe(true)
  })

  it('returns false for non-HEIC headers and types', () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const mp4Header = new Uint8Array([0x00, 0x00, 0x00, 0x18, ...asciiBytes('ftypisom')])
    const emptyBlob = new Blob([], { type: 'image/png' })

    expect(isHeic(emptyBlob, pngHeader)).toBe(false)
    expect(isHeic(new Blob([]), mp4Header)).toBe(false)
    expect(isHeic(new Blob([]), new Uint8Array([0, 0, 0]))).toBe(false)
  })
})

describe('isTiff', () => {
  it('detects little-endian and big-endian TIFF by magic bytes', () => {
    const emptyBlob = new Blob([])
    const littleEndian = new Uint8Array([0x49, 0x49, 0x2a, 0x00]) // II*\0
    const bigEndian = new Uint8Array([0x4d, 0x4d, 0x00, 0x2a]) // MM\0*

    expect(isTiff(emptyBlob, littleEndian)).toBe(true)
    expect(isTiff(emptyBlob, bigEndian)).toBe(true)
  })

  it('detects TIFF by MIME type or file extension', () => {
    const emptyHeader = new Uint8Array(0)
    expect(isTiff(new Blob([], { type: 'image/tiff' }), emptyHeader)).toBe(true)
    expect(isTiff(new File([], 'scan.tif'), emptyHeader)).toBe(true)
    expect(isTiff(new File([], 'scan.TIFF'), emptyHeader)).toBe(true)
  })

  it('returns false for non-TIFF headers and types', () => {
    const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

    expect(isTiff(new Blob([], { type: 'image/jpeg' }), jpegHeader)).toBe(false)
    expect(isTiff(new Blob([], { type: 'image/png' }), pngHeader)).toBe(false)
    expect(isTiff(new Blob([]), new Uint8Array([0x49, 0x49]))).toBe(false)
  })
})
