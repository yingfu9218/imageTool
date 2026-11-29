<script setup lang="ts">
import { RefreshLeft } from '@element-plus/icons-vue'
import Cropper from 'cropperjs'
import 'cropperjs/dist/cropper.css'
import { ElMessage } from 'element-plus'
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import ImagePreview from '@/components/ImagePreview.vue'
import { useImageLoader } from '@/composables/useImageLoader'
import { useIsMobile } from '@/composables/useIsMobile'
import { formatBytes } from '@/core/download'
import { sourceFormatOf } from '@/core/encode'
import { crop } from '@/core/transform'
import type { OutputFormat } from '@/core/types'
import { getToolByPath } from '@/router'

interface AspectPreset {
  label: string
  value: string
  ratio: number
}

const aspectPresets: AspectPreset[] = [
  { label: '自由', value: 'free', ratio: Number.NaN },
  { label: '1:1', value: '1:1', ratio: 1 },
  { label: '4:3', value: '4:3', ratio: 4 / 3 },
  { label: '3:4', value: '3:4', ratio: 3 / 4 },
  { label: '16:9', value: '16:9', ratio: 16 / 9 },
  { label: '9:16', value: '9:16', ratio: 9 / 16 },
  { label: '一寸证件照', value: 'id-1', ratio: 295 / 413 },
  { label: '二寸', value: 'id-2', ratio: 413 / 579 },
]

const tool = getToolByPath('/crop')
const isMobile = useIsMobile()

const { canvas: sourceCanvas, info: fileInfo, loading, load, reset } = useImageLoader()
const croppedCanvas = shallowRef<HTMLCanvasElement | null>(null)
const sourceUrl = ref('')
const cropImgRef = ref<HTMLImageElement | null>(null)

const baseDefaultFormat = ref<OutputFormat>('png')
const activePreset = ref('free')
const isCircle = ref(false)

const cropX = ref(0)
const cropY = ref(0)
const cropW = ref(1)
const cropH = ref(1)

let cropperInstance: Cropper | null = null
let isSyncingFromCropper = false
let isUnmounted = false

const effectiveDefaultFormat = computed<OutputFormat>(() =>
  isCircle.value ? 'png' : baseDefaultFormat.value,
)

function destroyCropper(): void {
  if (cropperInstance) {
    cropperInstance.destroy()
    cropperInstance = null
  }
}

function revokeSourceUrl(): void {
  if (sourceUrl.value) {
    URL.revokeObjectURL(sourceUrl.value)
    sourceUrl.value = ''
  }
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
      } else {
        reject(new Error('生成预览图失败'))
      }
    }, 'image/png')
  })
}

function initCropper(): void {
  const img = cropImgRef.value
  if (!img) return
  destroyCropper()
  cropperInstance = new Cropper(img, {
    viewMode: 1,
    autoCropArea: 0.85,
    responsive: true,
    background: true,
    checkOrientation: false,
    crop(event) {
      isSyncingFromCropper = true
      cropX.value = Math.max(0, Math.round(event.detail.x))
      cropY.value = Math.max(0, Math.round(event.detail.y))
      cropW.value = Math.max(1, Math.round(event.detail.width))
      cropH.value = Math.max(1, Math.round(event.detail.height))
      isSyncingFromCropper = false
    },
  })
}

function handlePresetChange(presetValue: string): void {
  activePreset.value = presetValue
  const found = aspectPresets.find((p) => p.value === presetValue)
  if (!found || !cropperInstance) return
  cropperInstance.setAspectRatio(found.ratio)
}

function syncDataToCropper(): void {
  if (isSyncingFromCropper || !cropperInstance) return
  cropperInstance.setData({
    x: cropX.value,
    y: cropY.value,
    width: Math.max(1, cropW.value),
    height: Math.max(1, cropH.value),
  })
}

function handleResetCrop(): void {
  activePreset.value = 'free'
  isCircle.value = false
  croppedCanvas.value = null
  if (cropperInstance) {
    cropperInstance.setAspectRatio(Number.NaN)
    cropperInstance.reset()
  }
}

function handleApplyCrop(): void {
  if (!sourceCanvas.value || !cropperInstance) return
  const data = cropperInstance.getData(true)
  if (data.width < 1 || data.height < 1) {
    ElMessage.warning('请选择有效的裁剪区域')
    return
  }
  croppedCanvas.value = crop(
    sourceCanvas.value,
    {
      x: data.x,
      y: data.y,
      width: data.width,
      height: data.height,
    },
    { circle: isCircle.value },
  )
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  destroyCropper()
  revokeSourceUrl()
  croppedCanvas.value = null

  const loaded = await load(file)
  if (!loaded || isUnmounted) return

  try {
    const { canvas, info } = loaded
    const needsCanvasUrl =
      /^image\/(hei[cf]|tiff?)/i.test(info.type) || /\.(hei[cf]|tiff?)$/i.test(file.name)
    const urlBlob = needsCanvasUrl ? await canvasToPngBlob(canvas) : file
    if (isUnmounted) return

    baseDefaultFormat.value = sourceFormatOf(info.type, info.name)
    activePreset.value = 'free'
    isCircle.value = false
    sourceUrl.value = URL.createObjectURL(urlBlob)
  } catch (err) {
    const msg = err instanceof Error ? err.message : '图片加载失败'
    ElMessage.error(msg)
  }
}

function handleRechoose(): void {
  destroyCropper()
  revokeSourceUrl()
  reset()
  croppedCanvas.value = null
}

onUnmounted(() => {
  isUnmounted = true
  destroyCropper()
  revokeSourceUrl()
  croppedCanvas.value = null
})
</script>

<template>
  <div class="tool-page crop-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '裁剪' }}</h1>
        <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
      </div>

      <el-button v-if="sourceCanvas" :icon="RefreshLeft" @click="handleRechoose">
        重新选择图片
      </el-button>
    </div>

    <ImageDropzone v-if="!sourceCanvas && !loading" @files="handleFiles" />

    <el-card v-if="loading" shadow="never" class="loading-card">
      <div class="loading-text">正在本地解码图片，请稍候…</div>
    </el-card>

    <template v-if="sourceCanvas && fileInfo && !loading">
      <el-card shadow="never" class="info-card">
        <el-descriptions :column="isMobile ? 1 : 4" size="small" border>
          <el-descriptions-item label="文件名">
            <span class="file-name">{{ fileInfo.name }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="原始大小">
            {{ formatBytes(fileInfo.size) }}
          </el-descriptions-item>
          <el-descriptions-item label="原图尺寸">
            {{ fileInfo.width }} × {{ fileInfo.height }} px
          </el-descriptions-item>
          <el-descriptions-item label="选区尺寸">
            {{ cropW }} × {{ cropH }} px
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <el-card shadow="never" class="controls-card">
        <div class="controls-stack">
          <div class="control-row">
            <span class="control-label">比例预设</span>
            <div class="preset-group">
              <el-button
                v-for="preset in aspectPresets"
                :key="preset.value"
                size="small"
                :type="activePreset === preset.value ? 'primary' : 'default'"
                @click="handlePresetChange(preset.value)"
              >
                {{ preset.label }}
              </el-button>
            </div>
          </div>

          <div class="control-row rect-inputs">
            <div class="coord-item">
              <span class="control-label">X</span>
              <el-input-number
                v-model="cropX"
                :min="0"
                :max="Math.max(0, fileInfo.width - 1)"
                :precision="0"
                size="small"
                controls-position="right"
                @change="syncDataToCropper"
              />
            </div>
            <div class="coord-item">
              <span class="control-label">Y</span>
              <el-input-number
                v-model="cropY"
                :min="0"
                :max="Math.max(0, fileInfo.height - 1)"
                :precision="0"
                size="small"
                controls-position="right"
                @change="syncDataToCropper"
              />
            </div>
            <div class="coord-item">
              <span class="control-label">宽</span>
              <el-input-number
                v-model="cropW"
                :min="1"
                :max="fileInfo.width"
                :precision="0"
                size="small"
                controls-position="right"
                @change="syncDataToCropper"
              />
            </div>
            <div class="coord-item">
              <span class="control-label">高</span>
              <el-input-number
                v-model="cropH"
                :min="1"
                :max="fileInfo.height"
                :precision="0"
                size="small"
                controls-position="right"
                @change="syncDataToCropper"
              />
            </div>

            <el-checkbox v-model="isCircle">圆形裁剪（默认 PNG 透明背景）</el-checkbox>
          </div>

          <div class="control-row action-row">
            <el-button @click="handleResetCrop">重置</el-button>
            <el-button type="primary" @click="handleApplyCrop">应用裁剪</el-button>
          </div>
        </div>
      </el-card>

      <div class="cropper-stage checkerboard-bg" :class="{ 'is-circle': isCircle }">
        <img
          v-if="sourceUrl"
          ref="cropImgRef"
          :src="sourceUrl"
          alt="待裁剪图片"
          class="cropper-source-img"
          @load="initCropper"
        />
      </div>

      <template v-if="croppedCanvas">
        <div class="result-section-header">裁剪结果预览</div>
        <ImagePreview :canvas="croppedCanvas" />
        <DownloadBar
          :canvas="croppedCanvas"
          :filename="fileInfo.name"
          :default-format="effectiveDefaultFormat"
        />
      </template>
    </template>
  </div>
</template>

<style scoped>
.page-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.loading-card {
  text-align: center;
}

.loading-text {
  padding: 32px 0;
  color: var(--el-text-color-secondary);
}

.file-name {
  word-break: break-all;
}

.controls-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.control-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.control-label {
  font-size: 14px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}

.preset-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.rect-inputs {
  gap: 14px;
}

.coord-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.coord-item :deep(.el-input-number) {
  width: 104px;
}

.action-row {
  justify-content: flex-end;
}

.cropper-stage {
  width: 100%;
  max-width: 100%;
  height: 460px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-light);
  overflow: hidden;
}

.cropper-stage :deep(.cropper-container) {
  max-width: 100%;
}

.cropper-source-img {
  display: block;
  max-width: 100%;
  max-height: 100%;
}

.cropper-stage.is-circle :deep(.cropper-view-box),
.cropper-stage.is-circle :deep(.cropper-face) {
  border-radius: 50%;
}

.result-section-header {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

@media (max-width: 768px) {
  .cropper-stage {
    height: min(360px, 58vh);
  }
}
</style>
