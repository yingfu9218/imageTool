import { describe, expect, it } from 'vitest'
import { computeLayout, MAX_COLLAGE_SIDE } from './collage'

describe('computeLayout', () => {
  it('computes horizontal layout with unified heights', () => {
    const layout = computeLayout(
      [
        { w: 400, h: 200 },
        { w: 600, h: 400 },
      ],
      {
        mode: 'horizontal',
        gap: 10,
        padding: 20,
        unifySize: true,
        cellWidth: 600,
      },
    )

    // Unified height is min(200, 400) = 200; second image scales to 300x200
    expect(layout.scaledDown).toBe(false)
    expect(layout.width).toBe(20 + 400 + 10 + 300 + 20)
    expect(layout.height).toBe(20 + 200 + 20)
    expect(layout.cells).toEqual([
      { x: 20, y: 20, w: 400, h: 200, index: 0 },
      { x: 430, y: 20, w: 300, h: 200, index: 1 },
    ])
  })

  it('computes vertical layout with unified widths', () => {
    const layout = computeLayout(
      [
        { w: 600, h: 300 },
        { w: 300, h: 200 },
      ],
      {
        mode: 'vertical',
        gap: 12,
        padding: 16,
        unifySize: true,
        cellWidth: 600,
      },
    )

    // Unified width is min(600, 300) = 300; first image scales to 300x150
    expect(layout.scaledDown).toBe(false)
    expect(layout.width).toBe(16 + 300 + 16)
    expect(layout.height).toBe(16 + 150 + 12 + 200 + 16)
    expect(layout.cells).toEqual([
      { x: 16, y: 16, w: 300, h: 150, index: 0 },
      { x: 16, y: 178, w: 300, h: 200, index: 1 },
    ])
  })

  it('computes grid layout with auto rows and equal square cells', () => {
    const layout = computeLayout(
      [
        { w: 800, h: 600 },
        { w: 500, h: 500 },
        { w: 1200, h: 400 },
        { w: 400, h: 800 },
        { w: 600, h: 600 },
      ],
      {
        mode: 'grid',
        columns: 3,
        gap: 10,
        padding: 20,
        unifySize: true,
        cellWidth: 200,
      },
    )

    // 3 cols x 2 rows
    expect(layout.scaledDown).toBe(false)
    expect(layout.width).toBe(20 * 2 + 3 * 200 + 2 * 10)
    expect(layout.height).toBe(20 * 2 + 2 * 200 + 1 * 10)
    expect(layout.cells).toHaveLength(5)
    expect(layout.cells[0]).toEqual({ x: 20, y: 20, w: 200, h: 200, index: 0 })
    expect(layout.cells[2]).toEqual({ x: 440, y: 20, w: 200, h: 200, index: 2 })
    expect(layout.cells[3]).toEqual({ x: 20, y: 230, w: 200, h: 200, index: 3 })
    expect(layout.cells[4]).toEqual({ x: 230, y: 230, w: 200, h: 200, index: 4 })
  })

  it('caps output dimensions uniformly at 16384 px per side', () => {
    const layout = computeLayout(
      [
        { w: 10000, h: 2000 },
        { w: 10000, h: 2000 },
      ],
      {
        mode: 'horizontal',
        gap: 0,
        padding: 0,
        unifySize: true,
        cellWidth: 600,
      },
    )

    expect(layout.scaledDown).toBe(true)
    expect(layout.width).toBe(MAX_COLLAGE_SIDE)
    expect(layout.height).toBeLessThanOrEqual(MAX_COLLAGE_SIDE)
    expect(layout.cells[0]!.w + layout.cells[1]!.w).toBeCloseTo(MAX_COLLAGE_SIDE, 0)
  })
})
