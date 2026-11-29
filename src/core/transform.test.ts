import { describe, expect, it } from 'vitest'
import { fitSize, rotatedBounds } from './transform'

describe('fitSize', () => {
  it('scales by percentage and rounds with minimum 1', () => {
    expect(fitSize(1000, 500, { percent: 50, keepRatio: true })).toEqual({
      width: 500,
      height: 250,
    })
    expect(fitSize(100, 100, { percent: 150, keepRatio: false })).toEqual({
      width: 150,
      height: 150,
    })
    expect(fitSize(10, 10, { percent: 1, keepRatio: true })).toEqual({
      width: 1,
      height: 1,
    })
  })

  it('calculates height from width when keepRatio is true', () => {
    expect(fitSize(1600, 900, { width: 800, keepRatio: true })).toEqual({
      width: 800,
      height: 450,
    })
    expect(fitSize(100, 33, { width: 50, keepRatio: true })).toEqual({
      width: 50,
      height: 17,
    })
  })

  it('calculates width from height when keepRatio is true', () => {
    expect(fitSize(1600, 900, { height: 450, keepRatio: true })).toEqual({
      width: 800,
      height: 450,
    })
  })

  it('fits within bounding box when both width and height are provided with keepRatio', () => {
    expect(fitSize(1600, 900, { width: 800, height: 800, keepRatio: true })).toEqual({
      width: 800,
      height: 450,
    })
    expect(fitSize(900, 1600, { width: 800, height: 800, keepRatio: true })).toEqual({
      width: 450,
      height: 800,
    })
  })

  it('respects independent width and height when keepRatio is false', () => {
    expect(fitSize(1600, 900, { width: 500, height: 500, keepRatio: false })).toEqual({
      width: 500,
      height: 500,
    })
    expect(fitSize(1600, 900, { width: 500, keepRatio: false })).toEqual({
      width: 500,
      height: 900,
    })
    expect(fitSize(1600, 900, { height: 500, keepRatio: false })).toEqual({
      width: 1600,
      height: 500,
    })
  })

  it('clamps results to at least 1x1', () => {
    expect(fitSize(1000, 10, { width: 1, keepRatio: true })).toEqual({
      width: 1,
      height: 1,
    })
    expect(fitSize(100, 100, { width: 0, height: -5, keepRatio: false })).toEqual({
      width: 1,
      height: 1,
    })
  })
})

describe('rotatedBounds', () => {
  it('handles multiples of 90 degrees exactly', () => {
    expect(rotatedBounds(800, 600, 0)).toEqual({ width: 800, height: 600 })
    expect(rotatedBounds(800, 600, 90)).toEqual({ width: 600, height: 800 })
    expect(rotatedBounds(800, 600, 180)).toEqual({ width: 800, height: 600 })
    expect(rotatedBounds(800, 600, 270)).toEqual({ width: 600, height: 800 })
    expect(rotatedBounds(800, 600, -90)).toEqual({ width: 600, height: 800 })
    expect(rotatedBounds(800, 600, 450)).toEqual({ width: 600, height: 800 })
  })

  it('expands bounding box for arbitrary angles', () => {
    // 100x100 rotated 45 deg -> 100 * sqrt(2) = 141.421... -> 142
    expect(rotatedBounds(100, 100, 45)).toEqual({ width: 142, height: 142 })
    expect(rotatedBounds(100, 100, -45)).toEqual({ width: 142, height: 142 })

    // 200x100 rotated 30 deg -> w = 200*cos30 + 100*sin30 = 223.21 -> 224
    // h = 200*sin30 + 100*cos30 = 186.60 -> 187
    expect(rotatedBounds(200, 100, 30)).toEqual({ width: 224, height: 187 })
  })
})
