import type { EncodeOptions, OutputFormat } from './types'

const SUPPORTED_FORMATS = new Set<OutputFormat>(['jpeg', 'png', 'webp', 'avif'])
const MINIMAL_WASM_MODULE = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])

let wasmSupportPromise: Promise<boolean> | null = null

export function clampQuality01(quality: number | undefined): number {
  if (quality === undefined || !Number.isFinite(quality)) {
    return 0.85
  }
  return Math.min(1, Math.max(0, quality))
}

function checkWebAssemblySupport(): Promise<boolean> {
  if (wasmSupportPromise) {
    return wasmSupportPromise
  }

  wasmSupportPromise = (async () => {
    if (
      typeof WebAssembly !== 'object' ||
      typeof WebAssembly.instantiate !== 'function'
    ) {
      return false
    }
    try {
      await WebAssembly.instantiate(MINIMAL_WASM_MODULE)
      return true
    } catch {
      return false
    }
  })()

  return wasmSupportPromise
}

export async function isJsquashSupported(format: OutputFormat): Promise<boolean> {
  if (!SUPPORTED_FORMATS.has(format)) {
    return false
  }
  return checkWebAssemblySupport()
}

export async function encodeWithJsquash(
  imageData: ImageData,
  opts: EncodeOptions,
): Promise<ArrayBuffer> {
  const { format, quality } = opts
  const q100 = Math.round(clampQuality01(quality) * 100)

  switch (format) {
    case 'jpeg': {
      const { encode } = await import('@jsquash/jpeg')
      return encode(imageData, { quality: q100 })
    }
    case 'webp': {
      const { encode } = await import('@jsquash/webp')
      return encode(imageData, { quality: q100 })
    }
    case 'avif': {
      const { encode } = await import('@jsquash/avif')
      return encode(imageData, { quality: q100 })
    }
    case 'png': {
      const { encode } = await import('@jsquash/png')
      let buf = await encode(imageData)
      if (quality === undefined) {
        try {
          const { optimise } = await import('@jsquash/oxipng')
          buf = await optimise(buf, { level: 2 })
        } catch {
          // Keep unoptimised PNG if oxipng fails
        }
      }
      return buf
    }
  }
}
