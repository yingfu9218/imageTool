import { describe, expect, it } from 'vitest'
import { renderFilename, uniqueName } from './batch'

describe('renderFilename', () => {
  it('renders default {name} template with output extension', () => {
    expect(
      renderFilename('{name}', {
        name: 'vacation',
        index: 1,
        w: 1920,
        h: 1080,
        ext: 'jpg',
      }),
    ).toBe('vacation.jpg')
  })

  it('supports {name}, {index}, {w}, {h}, and {ext} tokens', () => {
    expect(
      renderFilename('{index}_{name}_{w}x{h}.{ext}', {
        name: 'photo',
        index: 3,
        w: 800,
        h: 600,
        ext: 'webp',
      }),
    ).toBe('3_photo_800x600.webp')
  })

  it('does not append duplicate extension when {ext} is present', () => {
    expect(
      renderFilename('out-{name}.{ext}', {
        name: 'banner',
        index: 2,
        w: 400,
        h: 200,
        ext: '.png',
      }),
    ).toBe('out-banner.png')
  })

  it('sanitizes invalid filesystem characters', () => {
    expect(
      renderFilename('{name}:a/b\\c*d?e"f<g>h|i', {
        name: 'foo/bar:baz',
        index: 1,
        w: 100,
        h: 100,
        ext: 'png',
      }),
    ).toBe('foo_bar_baz_a_b_c_d_e_f_g_h_i.png')
  })

  it('falls back safely when template or name is empty', () => {
    expect(
      renderFilename('   ', {
        name: '',
        index: 1,
        w: 100,
        h: 100,
        ext: 'jpg',
      }),
    ).toBe('image.jpg')
  })
})

describe('uniqueName', () => {
  it('returns the original name when unused and records it', () => {
    const used = new Set<string>()
    expect(uniqueName('photo.jpg', used)).toBe('photo.jpg')
    expect(used.has('photo.jpg')).toBe(true)
  })

  it('deduplicates collisions by appending (1), (2), etc. before the extension', () => {
    const used = new Set<string>()
    expect(uniqueName('photo.jpg', used)).toBe('photo.jpg')
    expect(uniqueName('photo.jpg', used)).toBe('photo(1).jpg')
    expect(uniqueName('photo.jpg', used)).toBe('photo(2).jpg')
  })

  it('skips already-occupied numbered names', () => {
    const used = new Set<string>(['img.png', 'img(1).png'])
    expect(uniqueName('img.png', used)).toBe('img(2).png')
  })

  it('handles filenames without an extension', () => {
    const used = new Set<string>()
    expect(uniqueName('readme', used)).toBe('readme')
    expect(uniqueName('readme', used)).toBe('readme(1)')
  })
})
