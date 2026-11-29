import { describe, expect, it } from 'vitest'
import { convolve3x3, DEFAULT_ADJUSTMENTS, PRESETS, toCssFilter } from './filters'

function makeData(width: number, height: number, pixels: number[]): ImageData {
  const arr = new Uint8ClampedArray(pixels)
  if (typeof ImageData === 'function') {
    return new ImageData(arr, width, height)
  }
  return {
    data: arr,
    width,
    height,
    colorSpace: 'srgb',
  } as ImageData
}

describe('convolve3x3', () => {
  it('preserves pixels identically under the identity kernel', () => {
    const src = makeData(3, 3, [
      10, 20, 30, 255, 40, 50, 60, 200, 70, 80, 90, 150,
      100, 110, 120, 255, 130, 140, 150, 180, 160, 170, 180, 255,
      190, 200, 210, 100, 220, 230, 240, 50, 250, 15, 25, 255,
    ])
    const identity = [0, 0, 0, 0, 1, 0, 0, 0, 0]
    const out = convolve3x3(src, identity)

    expect(out.width).toBe(3)
    expect(out.height).toBe(3)
    expect(Array.from(out.data)).toEqual(Array.from(src.data))
    expect(out.data).not.toBe(src.data)
  })

  it('computes a known 3x3 convolution and preserves alpha', () => {
    // 3x3 image where center pixel is (90, 180, 270->255, 128) and surrounding are (0, 0, 0, 255)
    const pixels: number[] = []
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 3; x++) {
        if (x === 1 && y === 1) {
          pixels.push(90, 180, 45, 128)
        } else {
          pixels.push(0, 0, 0, 255)
        }
      }
    }
    const src = makeData(3, 3, pixels)
    // Uniform box blur 1/9
    const box = Array(9).fill(1 / 9) as number[]
    const out = convolve3x3(src, box)

    // Center pixel sees all 9 pixels: sum is (90, 180, 45) / 9 = (10, 20, 5), alpha stays 128
    const centerIdx = (1 * 3 + 1) * 4
    expect(out.data[centerIdx]).toBe(10)
    expect(out.data[centerIdx + 1]).toBe(20)
    expect(out.data[centerIdx + 2]).toBe(5)
    expect(out.data[centerIdx + 3]).toBe(128)

    // Sharpen kernel [0, -1, 0, -1, 5, -1, 0, -1, 0] on center (90, 180, 45) with 0 neighbors
    // -> (450->255, 900->255, 225)
    const sharp = [0, -1, 0, -1, 5, -1, 0, -1, 0]
    const sharpened = convolve3x3(src, sharp)
    expect(sharpened.data[centerIdx]).toBe(255)
    expect(sharpened.data[centerIdx + 1]).toBe(255)
    expect(sharpened.data[centerIdx + 2]).toBe(225)
    expect(sharpened.data[centerIdx + 3]).toBe(128)
  })
})

describe('toCssFilter and PRESETS', () => {
  it('returns none for default adjustments and formats active ones', () => {
    expect(toCssFilter(DEFAULT_ADJUSTMENTS)).toBe('none')
    expect(
      toCssFilter({
        ...DEFAULT_ADJUSTMENTS,
        brightness: 120,
        grayscale: 50,
        blur: 4,
      }),
    ).toBe('brightness(120%) blur(4px) grayscale(50%)')
  })

  it('includes all expected Chinese presets', () => {
    expect(PRESETS.map((p) => p.name)).toEqual([
      '原图',
      '黑白',
      '怀旧',
      '鲜艳',
      '冷调',
      '暖调',
      '胶片',
      '柔和',
      '高对比',
    ])
  })
})
