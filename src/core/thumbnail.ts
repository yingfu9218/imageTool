import { loadImage } from './load'
import { fitSize, resize } from './transform'

function isCanvasElement(
  input: File | Blob | HTMLCanvasElement,
): input is HTMLCanvasElement {
  return typeof HTMLCanvasElement !== 'undefined' && input instanceof HTMLCanvasElement
}

export async function makeThumbnail(
  input: File | Blob | HTMLCanvasElement,
  maxSize = 160,
): Promise<string> {
  const limit = Math.max(1, Math.round(maxSize))
  const ownedCanvas = !isCanvasElement(input)
  const decoded = isCanvasElement(input) ? input : await loadImage(input)

  try {
    const needsScale = decoded.width > limit || decoded.height > limit
    if (!needsScale) {
      return decoded.toDataURL('image/png')
    }

    const fitted = fitSize(decoded.width, decoded.height, {
      width: limit,
      height: limit,
      keepRatio: true,
    })
    const thumb = resize(decoded, fitted.width, fitted.height)
    try {
      return thumb.toDataURL('image/png')
    } finally {
      thumb.width = 0
      thumb.height = 0
    }
  } finally {
    if (ownedCanvas) {
      decoded.width = 0
      decoded.height = 0
    }
  }
}
