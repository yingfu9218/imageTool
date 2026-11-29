export interface ExifBasicGroup {
  make?: string
  model?: string
  lens?: string
  software?: string
}

export interface ExifShootingGroup {
  exposureTime?: string
  fNumber?: string
  iso?: string
  focalLength?: string
  flash?: string
  whiteBalance?: string
}

export interface ExifTimeGroup {
  dateTimeOriginal?: string
}

export interface ExifImageGroup {
  width?: number
  height?: number
  orientation?: string
  colorSpace?: string
}

export interface ExifGpsGroup {
  latitude: number
  longitude: number
  latitudeText: string
  longitudeText: string
  altitude?: string
}

export interface ExifSummary {
  basic: ExifBasicGroup
  shooting: ExifShootingGroup
  time: ExifTimeGroup
  image: ExifImageGroup
  gps: ExifGpsGroup | null
  raw: Record<string, unknown>
}

const ORIENTATION_LABELS: Record<number, string> = {
  1: '正常 (0°)',
  2: '水平翻转',
  3: '旋转 180°',
  4: '垂直翻转',
  5: '顺时针旋转 90° 并水平翻转',
  6: '顺时针旋转 90°',
  7: '逆时针旋转 90° 并水平翻转',
  8: '逆时针旋转 90°',
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatExifDate(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear()
    const m = pad2(value.getMonth() + 1)
    const d = pad2(value.getDate())
    const hh = pad2(value.getHours())
    const mm = pad2(value.getMinutes())
    const ss = pad2(value.getSeconds())
    return `${y}-${m}-${d} ${hh}:${mm}:${ss}`
  }
  if (typeof value === 'string' && value.trim()) {
    const match = /^(\d{4})[:/-](\d{2})[:/-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value.trim())
    if (match) {
      return `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}:${match[6]}`
    }
    return value.trim()
  }
  return undefined
}

export function formatExposure(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return ''
  }
  if (seconds >= 1) {
    const rounded = Number.parseFloat(seconds.toFixed(2))
    return `${rounded}s`
  }
  const denom = Math.max(1, Math.round(1 / seconds))
  return `1/${denom}s`
}

export function formatFNumber(fNumber: number): string {
  if (!Number.isFinite(fNumber) || fNumber <= 0) {
    return ''
  }
  const rounded = Number.parseFloat(fNumber.toFixed(2))
  return `f/${rounded}`
}

function formatFocalLength(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const rounded = Number.parseFloat(value.toFixed(1))
    return `${rounded}mm`
  }
  if (typeof value === 'string' && value.trim()) {
    return value.trim()
  }
  return undefined
}

function formatOrientation(value: unknown): string | undefined {
  if (typeof value === 'number') {
    return ORIENTATION_LABELS[value] ?? String(value)
  }
  if (typeof value === 'string' && value.trim()) {
    return value.trim()
  }
  return undefined
}

function formatColorSpace(value: unknown): string | undefined {
  if (value === 1) return 'sRGB'
  if (value === 2) return 'Adobe RGB'
  if (value === 65535) return 'Uncalibrated'
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : undefined
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  return undefined
}

function asPositiveNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value
  }
  return undefined
}

function isTypedArray(value: unknown): value is ArrayBufferView {
  return ArrayBuffer.isView(value)
}

function bytesToHexPreview(bytes: Uint8Array, maxBytes = 24): string {
  const sliceLen = Math.min(bytes.length, maxBytes)
  const parts: string[] = []
  for (let i = 0; i < sliceLen; i++) {
    parts.push(bytes[i]!.toString(16).padStart(2, '0'))
  }
  const suffix = bytes.length > maxBytes ? ` …（共 ${bytes.length} 字节）` : ''
  return `${parts.join(' ')}${suffix}`
}

export function formatRawValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (value instanceof Date) {
    return formatExifDate(value) ?? value.toISOString()
  }
  if (value instanceof ArrayBuffer) {
    return bytesToHexPreview(new Uint8Array(value))
  }
  if (isTypedArray(value)) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    return bytesToHexPreview(bytes)
  }
  if (Array.isArray(value)) {
    const preview = value.slice(0, 12).map((item) => formatRawValue(item))
    const suffix = value.length > 12 ? `, …（共 ${value.length} 项）` : ''
    return `[${preview.join(', ')}${suffix}]`
  }
  if (typeof value === 'string') {
    return value.length > 200 ? `${value.slice(0, 200)}…` : value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (typeof value === 'object') {
    try {
      const json = JSON.stringify(value)
      return json.length > 200 ? `${json.slice(0, 200)}…` : json
    } catch {
      return Object.prototype.toString.call(value)
    }
  }
  return String(value)
}

export async function readExif(file: File | Blob): Promise<ExifSummary | null> {
  const exifr = await import('exifr')
  const parse = exifr.parse ?? exifr.default?.parse
  if (!parse) {
    throw new Error('EXIF 解析模块加载失败')
  }

  const options = {
    tiff: true,
    exif: true,
    gps: true,
    ifd0: true as unknown as { skip?: (string | number)[] },
    xmp: false,
    icc: false,
  }

  let parsed: unknown
  try {
    parsed = await parse(file, options)
  } catch {
    return null
  }

  if (!parsed || typeof parsed !== 'object') {
    return null
  }

  const raw = parsed as Record<string, unknown>
  if (Object.keys(raw).length === 0) {
    return null
  }

  const lensModel = asNonEmptyString(raw.LensModel)
  const lensMake = asNonEmptyString(raw.LensMake)
  const lens =
    lensModel && lensMake && !lensModel.toLowerCase().includes(lensMake.toLowerCase())
      ? `${lensMake} ${lensModel}`
      : (lensModel ?? lensMake)

  const basic: ExifBasicGroup = {
    make: asNonEmptyString(raw.Make),
    model: asNonEmptyString(raw.Model),
    lens,
    software: asNonEmptyString(raw.Software),
  }

  const exposureNum = asPositiveNumber(raw.ExposureTime)
  const fNum = asPositiveNumber(raw.FNumber)
  const isoVal = raw.ISO ?? raw.ISOSpeedRatings
  const isoText =
    Array.isArray(isoVal) && isoVal.length > 0
      ? asNonEmptyString(isoVal[0])
      : asNonEmptyString(isoVal)

  const shooting: ExifShootingGroup = {
    exposureTime: exposureNum !== undefined ? formatExposure(exposureNum) : undefined,
    fNumber: fNum !== undefined ? formatFNumber(fNum) : undefined,
    iso: isoText,
    focalLength: formatFocalLength(raw.FocalLength),
    flash: asNonEmptyString(raw.Flash),
    whiteBalance: asNonEmptyString(raw.WhiteBalance),
  }

  const time: ExifTimeGroup = {
    dateTimeOriginal: formatExifDate(raw.DateTimeOriginal ?? raw.CreateDate),
  }

  const image: ExifImageGroup = {
    width: asPositiveNumber(raw.ExifImageWidth) ?? asPositiveNumber(raw.ImageWidth),
    height: asPositiveNumber(raw.ExifImageHeight) ?? asPositiveNumber(raw.ImageHeight),
    orientation: formatOrientation(raw.Orientation),
    colorSpace: formatColorSpace(raw.ColorSpace),
  }

  let gps: ExifGpsGroup | null = null
  const lat = raw.latitude
  const lon = raw.longitude
  if (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon)
  ) {
    const altRaw = raw.GPSAltitude
    const altRef = raw.GPSAltitudeRef
    let altitude: string | undefined
    if (typeof altRaw === 'number' && Number.isFinite(altRaw)) {
      const signedAlt = altRef === 1 ? -Math.abs(altRaw) : altRaw
      altitude = `${Number.parseFloat(signedAlt.toFixed(1))} m`
    }
    gps = {
      latitude: lat,
      longitude: lon,
      latitudeText: lat.toFixed(6),
      longitudeText: lon.toFixed(6),
      altitude,
    }
  }

  return {
    basic,
    shooting,
    time,
    image,
    gps,
    raw,
  }
}
