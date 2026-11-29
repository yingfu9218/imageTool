import * as Comlink from 'comlink'
import { encodeWithJsquash, isJsquashSupported } from '../core/jsquash'
import type { EncodeOptions, OutputFormat } from '../core/types'

const encodeWorkerApi = {
  async encode(imageData: ImageData, opts: EncodeOptions): Promise<ArrayBuffer> {
    const buf = await encodeWithJsquash(imageData, opts)
    return Comlink.transfer(buf, [buf])
  },

  async isSupported(format: OutputFormat): Promise<boolean> {
    return isJsquashSupported(format)
  },
}

export type EncodeWorkerApi = typeof encodeWorkerApi

Comlink.expose(encodeWorkerApi)
