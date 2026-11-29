import { describe, expect, it } from 'vitest'
import { formatBytes, replaceExt } from './download'

describe('formatBytes', () => {
  it('formats zero and non-positive values as 0 B', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(-10)).toBe('0 B')
    expect(formatBytes(Number.NaN)).toBe('0 B')
  })

  it('formats byte values without decimals', () => {
    expect(formatBytes(1)).toBe('1 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1023)).toBe('1023 B')
  })

  it('formats KB, MB, and GB values with two decimal places', () => {
    expect(formatBytes(1024)).toBe('1.00 KB')
    expect(formatBytes(1536)).toBe('1.50 KB')
    expect(formatBytes(1.23 * 1024 * 1024)).toBe('1.23 MB')
    expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe('2.50 GB')
  })
})

describe('replaceExt', () => {
  it('replaces standard file extensions', () => {
    expect(replaceExt('photo.png', 'jpg')).toBe('photo.jpg')
    expect(replaceExt('photo.JPEG', 'webp')).toBe('photo.webp')
  })

  it('strips leading dots from the new extension', () => {
    expect(replaceExt('photo.png', '.avif')).toBe('photo.avif')
  })

  it('handles filenames with multiple dots or no extension', () => {
    expect(replaceExt('my.vacation.photo.png', 'jpg')).toBe('my.vacation.photo.jpg')
    expect(replaceExt('README', 'png')).toBe('README.png')
    expect(replaceExt('.hidden', 'png')).toBe('.hidden.png')
  })
})
