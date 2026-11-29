import { describe, expect, it } from 'vitest'
import { maskBoundingBox } from './inpaint'

function makeMask(width: number, height: number, painted: [number, number, number?][]): ImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  for (const [x, y, alpha = 255] of painted) {
    const idx = (y * width + x) * 4
    data[idx] = 255
    data[idx + 1] = 255
    data[idx + 2] = 255
    data[idx + 3] = alpha
  }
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

describe('maskBoundingBox', () => {
  it('returns null for an empty mask', () => {
    const mask = makeMask(10, 10, [])
    expect(maskBoundingBox(mask)).toBeNull()
  })

  it('returns a 1x1 box for a single masked pixel', () => {
    const mask = makeMask(10, 10, [[4, 7, 1]])
    expect(maskBoundingBox(mask)).toEqual({ x: 4, y: 7, width: 1, height: 1 })
  })

  it('computes tight bounding box across scattered masked pixels', () => {
    const mask = makeMask(20, 15, [
      [3, 2, 255],
      [12, 5, 128],
      [8, 11, 255],
      [1, 1, 0], // zero alpha should be ignored
    ])
    expect(maskBoundingBox(mask)).toEqual({
      x: 3,
      y: 2,
      width: 10,
      height: 10,
    })
  })
})
