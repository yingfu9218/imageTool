import { describe, expect, it } from 'vitest'
import { anchorPoint, type WatermarkPosition } from './watermark'

describe('anchorPoint', () => {
  it('computes all 9 anchor positions with margin', () => {
    const imgW = 1000
    const imgH = 800
    const markW = 200
    const markH = 100
    const margin = 20

    const expected: Record<WatermarkPosition, { x: number; y: number }> = {
      tl: { x: 20, y: 20 },
      tc: { x: 400, y: 20 },
      tr: { x: 780, y: 20 },
      ml: { x: 20, y: 350 },
      mc: { x: 400, y: 350 },
      mr: { x: 780, y: 350 },
      bl: { x: 20, y: 680 },
      bc: { x: 400, y: 680 },
      br: { x: 780, y: 680 },
    }

    for (const [pos, point] of Object.entries(expected) as [
      WatermarkPosition,
      { x: number; y: number },
    ][]) {
      expect(anchorPoint(imgW, imgH, markW, markH, pos, margin)).toEqual(point)
    }
  })

  it('handles zero margin', () => {
    expect(anchorPoint(500, 400, 100, 50, 'tl', 0)).toEqual({ x: 0, y: 0 })
    expect(anchorPoint(500, 400, 100, 50, 'br', 0)).toEqual({ x: 400, y: 350 })
    expect(anchorPoint(500, 400, 100, 50, 'mc', 0)).toEqual({ x: 200, y: 175 })
  })
})
