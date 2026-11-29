import { ElMessage } from 'element-plus'
import { onUnmounted, ref, shallowRef } from 'vue'
import { getImageInfo, loadImage } from '@/core/load'
import type { ImageInfo } from '@/core/types'

const LARGE_IMAGE_MEGAPIXELS = 20

export interface LoadedImageResult {
  canvas: HTMLCanvasElement
  info: ImageInfo
  file: File
}

export function useImageLoader() {
  const canvas = shallowRef<HTMLCanvasElement | null>(null)
  const info = ref<ImageInfo | null>(null)
  const file = shallowRef<File | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const warnedFiles = new WeakSet<File>()
  let requestId = 0
  let unmounted = false

  function reset(): void {
    requestId++
    loading.value = false
    error.value = null
    canvas.value = null
    info.value = null
    file.value = null
  }

  async function load(target: File): Promise<LoadedImageResult | null> {
    const currentId = ++requestId
    loading.value = true
    error.value = null
    try {
      const decoded = await loadImage(target)
      if (unmounted || currentId !== requestId) {
        decoded.width = 0
        decoded.height = 0
        return null
      }
      const imageInfo = getImageInfo(target, decoded)
      canvas.value = decoded
      info.value = imageInfo
      file.value = target

      const megapixels = (imageInfo.width * imageInfo.height) / 1_000_000
      if (megapixels > LARGE_IMAGE_MEGAPIXELS && !warnedFiles.has(target)) {
        warnedFiles.add(target)
        const mpText = Math.round(megapixels)
        ElMessage.warning(`图片较大（${mpText} MP），处理可能较慢`)
      }

      return { canvas: decoded, info: imageInfo, file: target }
    } catch (err) {
      if (unmounted || currentId !== requestId) {
        return null
      }
      const msg = err instanceof Error ? err.message : '图片加载失败'
      error.value = msg
      ElMessage.error(msg)
      return null
    } finally {
      if (!unmounted && currentId === requestId) {
        loading.value = false
      }
    }
  }

  onUnmounted(() => {
    unmounted = true
    requestId++
    canvas.value = null
    info.value = null
    file.value = null
  })

  return {
    canvas,
    info,
    file,
    loading,
    error,
    load,
    reset,
  }
}
