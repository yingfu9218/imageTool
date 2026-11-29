export type OutputFormat = 'jpeg' | 'png' | 'webp' | 'avif'

export interface EncodeOptions {
  format: OutputFormat
  /** 0-1 */
  quality?: number
  /** Fill color when flattening transparency for JPEG (default '#ffffff') */
  background?: string
}

export interface ImageInfo {
  name: string
  size: number
  type: string
  width: number
  height: number
}
