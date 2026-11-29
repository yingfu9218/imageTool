import { describe, expect, it } from 'vitest'
import { formatExposure, formatFNumber } from './exif'

describe('formatExposure', () => {
  it('formats fractional exposures as 1/Ns', () => {
    expect(formatExposure(1 / 250)).toBe('1/250s')
    expect(formatExposure(0.004)).toBe('1/250s')
    expect(formatExposure(1 / 60)).toBe('1/60s')
    expect(formatExposure(0.5)).toBe('1/2s')
  })

  it('formats exposures of 1 second or longer cleanly', () => {
    expect(formatExposure(1)).toBe('1s')
    expect(formatExposure(2.5)).toBe('2.5s')
    expect(formatExposure(30)).toBe('30s')
  })

  it('returns empty string for invalid or non-positive values', () => {
    expect(formatExposure(0)).toBe('')
    expect(formatExposure(-0.1)).toBe('')
    expect(formatExposure(Number.NaN)).toBe('')
  })
})

describe('formatFNumber', () => {
  it('formats standard aperture values as f/N', () => {
    expect(formatFNumber(2.8)).toBe('f/2.8')
    expect(formatFNumber(1.8)).toBe('f/1.8')
    expect(formatFNumber(4)).toBe('f/4')
    expect(formatFNumber(5.6)).toBe('f/5.6')
    expect(formatFNumber(0.95)).toBe('f/0.95')
  })

  it('returns empty string for invalid or non-positive values', () => {
    expect(formatFNumber(0)).toBe('')
    expect(formatFNumber(-2.8)).toBe('')
    expect(formatFNumber(Number.POSITIVE_INFINITY)).toBe('')
  })
})
