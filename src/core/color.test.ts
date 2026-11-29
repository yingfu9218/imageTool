import { describe, expect, it } from 'vitest'
import { formatColor, hexToRgb, medianCut, rgbToHex, rgbToHsl } from './color'

describe('color conversions', () => {
  it('converts RGB to uppercase HEX', () => {
    expect(rgbToHex({ r: 255, g: 0, b: 128 })).toBe('#FF0080')
    expect(rgbToHex({ r: 0, g: 0, b: 0 })).toBe('#000000')
    expect(rgbToHex({ r: 255, g: 255, b: 255 })).toBe('#FFFFFF')
  })

  it('parses 6-digit and 3-digit HEX strings to RGB', () => {
    expect(hexToRgb('#ff0080')).toEqual({ r: 255, g: 0, b: 128 })
    expect(hexToRgb('0af')).toEqual({ r: 0, g: 170, b: 255 })
    expect(hexToRgb('#FFF')).toEqual({ r: 255, g: 255, b: 255 })
    expect(hexToRgb('invalid')).toBeNull()
  })

  it('converts RGB to HSL accurately', () => {
    expect(rgbToHsl({ r: 255, g: 0, b: 0 })).toEqual({ h: 0, s: 100, l: 50 })
    expect(rgbToHsl({ r: 0, g: 255, b: 0 })).toEqual({ h: 120, s: 100, l: 50 })
    expect(rgbToHsl({ r: 0, g: 0, b: 255 })).toEqual({ h: 240, s: 100, l: 50 })
    expect(rgbToHsl({ r: 128, g: 128, b: 128 })).toEqual({ h: 0, s: 0, l: 50 })
  })

  it('formats colors in hex, rgb, and hsl', () => {
    const color = { r: 67, g: 142, b: 219 }
    expect(formatColor(color, 'hex')).toBe('#438EDB')
    expect(formatColor(color, 'rgb')).toBe('rgb(67, 142, 219)')
    expect(formatColor(color, 'hsl')).toBe('hsl(210, 68%, 56%)')
  })
})

describe('medianCut', () => {
  it('extracts two dominant colours with accurate ratios and skips transparent pixels', () => {
    // 70 red pixels, 30 blue pixels, 20 transparent green pixels (alpha < 128)
    const pixels = new Uint8ClampedArray((70 + 30 + 20) * 4)
    let offset = 0

    for (let i = 0; i < 70; i++) {
      pixels[offset++] = 255
      pixels[offset++] = 0
      pixels[offset++] = 0
      pixels[offset++] = 255
    }
    for (let i = 0; i < 30; i++) {
      pixels[offset++] = 0
      pixels[offset++] = 0
      pixels[offset++] = 255
      pixels[offset++] = 255
    }
    for (let i = 0; i < 20; i++) {
      pixels[offset++] = 0
      pixels[offset++] = 255
      pixels[offset++] = 0
      pixels[offset++] = 64
    }

    const palette = medianCut(pixels, 6)
    expect(palette).toHaveLength(2)
    expect(palette[0]).toMatchObject({ r: 255, g: 0, b: 0 })
    expect(palette[0]!.ratio).toBeCloseTo(0.7, 5)
    expect(palette[1]).toMatchObject({ r: 0, g: 0, b: 255 })
    expect(palette[1]!.ratio).toBeCloseTo(0.3, 5)
  })

  it('returns empty array when all pixels are transparent', () => {
    const pixels = new Uint8ClampedArray([255, 0, 0, 0, 0, 255, 0, 127])
    expect(medianCut(pixels, 6)).toEqual([])
  })
})
