import { describe, expect, it, vi } from 'vitest'
import { binarySearchQuality } from './compress'

describe('binarySearchQuality', () => {
  it('finds the highest quality whose encoded size is <= target', async () => {
    // Monotonic fake encoder: size = Math.round(q * 1000)
    const encodeFn = vi.fn(async (q: number) => Math.round(q * 1000))

    const res = await binarySearchQuality(encodeFn, 630, {
      minQ: 0.05,
      maxQ: 0.95,
      maxIter: 12,
    })

    expect(res.reachedTarget).toBe(true)
    expect(res.size).toBeLessThanOrEqual(630)
    expect(res.quality).toBeGreaterThan(0.62)
    expect(res.quality).toBeLessThanOrEqual(0.631)
  })

  it('returns maxQ immediately when maxQ already meets target', async () => {
    const encodeFn = vi.fn(async (q: number) => Math.round(q * 500))

    const res = await binarySearchQuality(encodeFn, 1000, {
      minQ: 0.1,
      maxQ: 0.9,
      maxIter: 8,
    })

    expect(res.reachedTarget).toBe(true)
    expect(res.quality).toBe(0.9)
    expect(res.size).toBe(450)
    expect(encodeFn).toHaveBeenCalledTimes(1)
  })

  it('returns minQ with reachedTarget=false when target is impossible', async () => {
    const encodeFn = vi.fn(async (q: number) => Math.round(200 + q * 800))

    const res = await binarySearchQuality(encodeFn, 100, {
      minQ: 0.05,
      maxQ: 0.95,
      maxIter: 8,
    })

    expect(res.reachedTarget).toBe(false)
    expect(res.quality).toBe(0.05)
    expect(res.size).toBe(240)
    expect(encodeFn).toHaveBeenCalledTimes(2)
  })

  it('works with non-linear monotonic curves', async () => {
    // Quadratic size growth: size = 50 + 1000 * q^2
    // Target 300 => q^2 = 0.25 => q = 0.5
    const encodeFn = async (q: number) => Math.round(50 + 1000 * q * q)

    const res = await binarySearchQuality(encodeFn, 300, {
      minQ: 0.01,
      maxQ: 1,
      maxIter: 14,
    })

    expect(res.reachedTarget).toBe(true)
    expect(res.size).toBeLessThanOrEqual(300)
    expect(res.quality).toBeCloseTo(0.5, 2)
  })
})
