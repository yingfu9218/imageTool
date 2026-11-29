import { describe, expect, it } from 'vitest'
import { extOf, mimeOf } from './encode'

describe('encode helpers', () => {
  it('returns the expected MIME type for each output format', () => {
    expect(mimeOf('jpeg')).toBe('image/jpeg')
    expect(mimeOf('png')).toBe('image/png')
    expect(mimeOf('webp')).toBe('image/webp')
    expect(mimeOf('avif')).toBe('image/avif')
  })

  it('returns the expected file extension for each output format', () => {
    expect(extOf('jpeg')).toBe('jpg')
    expect(extOf('png')).toBe('png')
    expect(extOf('webp')).toBe('webp')
    expect(extOf('avif')).toBe('avif')
  })
})
