import { describe, expect, it } from 'vitest'
import { averageBlock } from './mosaic'

function makeImageData(width: number, height: number, pixels: number[]): ImageData {
  const data = new Uint8ClampedArray(pixels)
  if (typeof ImageData === 'function') {
    return new ImageData(data, width, height)
  }
  return {
    data,
    width,
    height,
    colorSpace: 'srgb',
  } as ImageData
}

describe('averageBlock', () => {
  it('averages RGBA values inside a sub-block', () => {
    // 2x2 image:
    // (0,0) = [0, 100, 200, 255], (1,0) = [100, 200, 0, 255]
    // (0,1) = [200, 0, 100, 155], (1,1) = [100, 100, 100, 255]
    const img = makeImageData(2, 2, [
      0, 100, 200, 255, 100, 200, 0, 255,
      200, 0, 100, 155, 100, 100, 100, 255,
    ])

    expect(averageBlock(img, 0, 0, 2, 2)).toEqual([100, 100, 100, 230])
    expect(averageBlock(img, 0, 0, 1, 2)).toEqual([100, 50, 150, 205])
  })

  it('clamps block coordinates to image boundaries', () => {
    const img = makeImageData(2, 2, [
      10, 20, 30, 255, 50, 60, 70, 255,
      90, 100, 110, 255, 130, 140, 150, 255,
    ])
    // Block starts at (1, 1) with size 4x4 -> clamped to just pixel (1, 1)
    expect(averageBlock(img, 1, 1, 4, 4)).toEqual([130, 140, 150, 255])
  })

  it('returns [0, 0, 0, 0] for an out-of-bounds or empty region', () => {
    const img = makeImageData(2, 2, new Array(16).fill(100) as number[])
    expect(averageBlock(img, 5, 5, 2, 2)).toEqual([0, 0, 0, 0])
    expect(averageBlock(img, 0, 0, 0, 2)).toEqual([0, 0, 0, 0])
  })
})
