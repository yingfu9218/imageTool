<script setup lang="ts">
import { Delete, RefreshLeft, Upload } from '@element-plus/icons-vue'
import { ElMessage, type UploadFile } from 'element-plus'
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import { formatBytes } from '@/core/download'
import { sourceFormatOf } from '@/core/encode'
import { getImageInfo, loadImage } from '@/core/load'
import { fitSize, resize } from '@/core/transform'
import type { ImageInfo, OutputFormat } from '@/core/types'
import {
  applyWatermark,
  type ImageWatermark,
  type TextWatermark,
  type Watermark,
  type WatermarkLayout,
  type WatermarkPosition,
} from '@/core/watermark'
import { getToolByPath } from '@/router'

const PREVIEW_MAX_SIDE = 1600

const tool = getToolByPath('/watermark')

const fontOptions = [
  { label: '系统默认', value: 'sans-serif' },
  { label: '宋体', value: "'Songti SC', SimSun, serif" },
  { label: '黑体', value: "'PingFang SC', 'Heiti SC', SimHei, sans-serif" },
  { label: '楷体', value: "'Kaiti SC', KaiTi, serif" },
  { label: '等宽字体', value: 'monospace' },
]

const positionCells: { value: WatermarkPosition; label: string }[] = [
  { value: 'tl', label: '左上' },
  { value: 'tc', label: '中上' },
  { value: 'tr', label: '右上' },
  { value: 'ml', label: '左中' },
  { value: 'mc', label: '居中' },
  { value: 'mr', label: '右中' },
  { value: 'bl', label: '左下' },
  { value: 'bc', label: '中下' },
  { value: 'br', label: '右下' },
]

const sourceCanvas = shallowRef<HTMLCanvasElement | null>(null)
const previewBaseCanvas = shallowRef<HTMLCanvasElement | null>(null)
const previewCanvasRef = ref<HTMLCanvasElement | null>(null)
const fileInfo = ref<ImageInfo | null>(null)
const loading = ref(false)
const defaultFormat = ref<OutputFormat>('png')

// Watermark tab & text options
const markTab = ref<'text' | 'image'>('text')
const textContent = ref('示例水印')
const fontFamily = ref('sans-serif')
const fontSize = ref(36)
const textColor = ref<string | null>('rgba(255, 255, 255, 0.95)')
const bold = ref(false)
const strokeEnabled = ref(false)
const strokeColor = ref<string | null>('rgba(0, 0, 0, 0.75)')
const strokeWidth = ref(2)
const shadowEnabled = ref(true)

// Image watermark options
const logoCanvas = shallowRef<HTMLCanvasElement | null>(null)
const logoPreviewDataUrl = ref('')
const logoName = ref('')
const imageScale = ref(20) // percentage 2..100

// Layout options
const layoutMode = ref<'single' | 'free' | 'tile'>('single')
const position = ref<WatermarkPosition>('br')
const opacity = ref(60) // percentage 0..100
const rotation = ref(0) // -90..90 deg
const margin = ref(24) // image px
const gapX = ref(80) // image px
const gapY = ref(80) // image px
const freeX = ref(0.5)
const freeY = ref(0.5)

const isDraggingFree = ref(false)
const exportRevision = ref(0)

let rafId: number | null = null
let activeDragPointerId: number | null = null

const maxFontSize = computed(() => {
  const w = fileInfo.value?.width ?? 1000
  return Math.max(120, Math.round(w * 0.25))
})

const maxMargin = computed(() => {
  const w = fileInfo.value?.width ?? 1000
  const h = fileInfo.value?.height ?? 1000
  return Math.max(200, Math.round(Math.min(w, h) * 0.25))
})

const maxGap = computed(() => {
  const w = fileInfo.value?.width ?? 1000
  const h = fileInfo.value?.height ?? 1000
  return Math.max(300, Math.round(Math.max(w, h) * 0.4))
})

const previewScale = computed(() => {
  const src = sourceCanvas.value
  const preview = previewBaseCanvas.value
  if (!src || !preview || src.width <= 0) return 1
  return preview.width / src.width
})

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val))
}

function buildWatermark(scaleRatio: number): Watermark | null {
  if (markTab.value === 'text') {
    const mark: TextWatermark = {
      kind: 'text',
      text: textContent.value,
      fontFamily: fontFamily.value,
      fontSize: Math.max(4, fontSize.value * scaleRatio),
      color: textColor.value || 'rgba(255, 255, 255, 0.95)',
      bold: bold.value,
      shadow: shadowEnabled.value,
    }
    if (strokeEnabled.value) {
      mark.strokeColor = strokeColor.value || 'rgba(0, 0, 0, 0.75)'
      mark.strokeWidth = Math.max(0.5, strokeWidth.value * scaleRatio)
    }
    return mark
  }

  if (!logoCanvas.value) {
    return null
  }
  const mark: ImageWatermark = {
    kind: 'image',
    image: logoCanvas.value,
    scale: clamp(imageScale.value / 100, 0.02, 1),
  }
  return mark
}

function buildLayout(scaleRatio: number): WatermarkLayout {
  const base = {
    opacity: clamp(opacity.value / 100, 0, 1),
    rotation: rotation.value,
    margin: Math.max(0, margin.value * scaleRatio),
  }
  if (layoutMode.value === 'single') {
    return {
      ...base,
      mode: 'single',
      position: position.value,
    }
  }
  if (layoutMode.value === 'free') {
    return {
      ...base,
      mode: 'free',
      x: freeX.value,
      y: freeY.value,
    }
  }
  return {
    ...base,
    mode: 'tile',
    gapX: Math.max(0, gapX.value * scaleRatio),
    gapY: Math.max(0, gapY.value * scaleRatio),
  }
}

function renderPreviewNow(): void {
  const base = previewBaseCanvas.value
  const target = previewCanvasRef.value
  if (!base || !target) return

  const scale = previewScale.value
  const mark = buildWatermark(scale)
  const rendered = mark ? applyWatermark(base, mark, buildLayout(scale)) : base

  if (target.width !== rendered.width || target.height !== rendered.height) {
    target.width = rendered.width
    target.height = rendered.height
  }
  const ctx = target.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, target.width, target.height)
  ctx.drawImage(rendered, 0, 0)
}

function schedulePreviewRender(): void {
  exportRevision.value++
  if (rafId !== null) return
  rafId = window.requestAnimationFrame(() => {
    rafId = null
    renderPreviewNow()
  })
}

function renderFullRes(): HTMLCanvasElement | null {
  const src = sourceCanvas.value
  if (!src) return null
  const mark = buildWatermark(1)
  if (!mark) return src
  return applyWatermark(src, mark, buildLayout(1))
}

function updateFreePosition(event: PointerEvent): void {
  const canvas = previewCanvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  freeX.value = clamp((event.clientX - rect.left) / rect.width, 0, 1)
  freeY.value = clamp((event.clientY - rect.top) / rect.height, 0, 1)
}

function handlePreviewPointerDown(event: PointerEvent): void {
  if (layoutMode.value !== 'free') return
  if (event.pointerType === 'mouse' && event.button !== 0) return
  const canvas = previewCanvasRef.value
  if (!canvas) return
  event.preventDefault()
  activeDragPointerId = event.pointerId
  isDraggingFree.value = true
  canvas.setPointerCapture(event.pointerId)
  updateFreePosition(event)
}

function handlePreviewPointerMove(event: PointerEvent): void {
  if (!isDraggingFree.value || event.pointerId !== activeDragPointerId) return
  event.preventDefault()
  updateFreePosition(event)
}

function handlePreviewPointerUp(event: PointerEvent): void {
  if (!isDraggingFree.value || event.pointerId !== activeDragPointerId) return
  const canvas = previewCanvasRef.value
  if (canvas && canvas.hasPointerCapture(event.pointerId)) {
    canvas.releasePointerCapture(event.pointerId)
  }
  isDraggingFree.value = false
  activeDragPointerId = null
}

async function handleLogoChange(uploadFile: UploadFile): Promise<void> {
  const raw = uploadFile.raw
  if (!raw) return
  try {
    const canvas = await loadImage(raw)
    logoCanvas.value = canvas
    logoName.value = raw.name
    const thumbSize = fitSize(canvas.width, canvas.height, {
      width: 96,
      height: 96,
      keepRatio: true,
    })
    const thumb =
      canvas.width > 96 || canvas.height > 96
        ? resize(canvas, thumbSize.width, thumbSize.height)
        : canvas
    logoPreviewDataUrl.value = thumb.toDataURL('image/png')
    schedulePreviewRender()
  } catch (err) {
    const msg = err instanceof Error ? err.message : '水印图片加载失败'
    ElMessage.error(msg)
  }
}

function clearLogo(): void {
  logoCanvas.value = null
  logoName.value = ''
  logoPreviewDataUrl.value = ''
  schedulePreviewRender()
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  loading.value = true
  try {
    const canvas = await loadImage(file)
    const info = getImageInfo(file, canvas)
    const needsDownscale =
      canvas.width > PREVIEW_MAX_SIDE || canvas.height > PREVIEW_MAX_SIDE
    const previewBase = needsDownscale
      ? (() => {
          const fitted = fitSize(canvas.width, canvas.height, {
            width: PREVIEW_MAX_SIDE,
            height: PREVIEW_MAX_SIDE,
            keepRatio: true,
          })
          return resize(canvas, fitted.width, fitted.height)
        })()
      : canvas

    sourceCanvas.value = canvas
    previewBaseCanvas.value = previewBase
    fileInfo.value = info
    defaultFormat.value = sourceFormatOf(info.type, info.name)

    fontSize.value = Math.max(12, Math.round(info.width * 0.04))
    margin.value = Math.max(8, Math.round(Math.min(info.width, info.height) * 0.03))
    const defaultGap = Math.max(40, Math.round(info.width * 0.08))
    gapX.value = defaultGap
    gapY.value = defaultGap
    freeX.value = 0.5
    freeY.value = 0.5

    await nextTick()
    renderPreviewNow()
  } catch (err) {
    const msg = err instanceof Error ? err.message : '图片加载失败'
    ElMessage.error(msg)
  } finally {
    loading.value = false
  }
}

function handleRechoose(): void {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId)
    rafId = null
  }
  sourceCanvas.value = null
  previewBaseCanvas.value = null
  fileInfo.value = null
}

watch(
  [
    markTab,
    textContent,
    fontFamily,
    fontSize,
    textColor,
    bold,
    strokeEnabled,
    strokeColor,
    strokeWidth,
    shadowEnabled,
    logoCanvas,
    imageScale,
    layoutMode,
    position,
    opacity,
    rotation,
    margin,
    gapX,
    gapY,
    freeX,
    freeY,
  ],
  () => {
    if (!previewBaseCanvas.value) return
    schedulePreviewRender()
  },
)

onUnmounted(() => {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId)
    rafId = null
  }
})
</script>

<template>
  <div class="tool-page watermark-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '加水印' }}</h1>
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
        <el-descriptions :column="3" size="small" border>
          <el-descriptions-item label="文件名">
            <span class="file-name">{{ fileInfo.name }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="原始大小">
            {{ formatBytes(fileInfo.size) }}
          </el-descriptions-item>
          <el-descriptions-item label="原图尺寸">
            {{ fileInfo.width }} × {{ fileInfo.height }} px
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <div class="workspace-grid">
        <el-card shadow="never" class="controls-card">
          <el-tabs v-model="markTab" class="mark-tabs">
            <el-tab-pane label="文字水印" name="text">
              <div class="controls-stack">
                <div class="field-block">
                  <span class="control-label">水印文字（支持换行）</span>
                  <el-input
                    v-model="textContent"
                    type="textarea"
                    :rows="2"
                    placeholder="输入水印文字"
                  />
                </div>

                <div class="control-row">
                  <span class="control-label">字体</span>
                  <el-select v-model="fontFamily" class="font-select">
                    <el-option
                      v-for="opt in fontOptions"
                      :key="opt.value"
                      :label="opt.label"
                      :value="opt.value"
                    />
                  </el-select>
                </div>

                <div class="slider-row">
                  <span class="control-label">字号</span>
                  <el-slider
                    v-model="fontSize"
                    :min="8"
                    :max="maxFontSize"
                    class="flex-slider"
                  />
                  <span class="value-text">{{ fontSize }} px</span>
                </div>

                <div class="control-row">
                  <span class="control-label">颜色</span>
                  <el-color-picker v-model="textColor" show-alpha />
                  <el-checkbox v-model="bold">粗体</el-checkbox>
                  <el-checkbox v-model="shadowEnabled">阴影</el-checkbox>
                </div>

                <div class="control-row">
                  <span class="control-label">描边</span>
                  <el-switch v-model="strokeEnabled" />
                  <template v-if="strokeEnabled">
                    <el-color-picker v-model="strokeColor" show-alpha />
                    <el-slider
                      v-model="strokeWidth"
                      :min="1"
                      :max="20"
                      class="stroke-slider"
                    />
                    <span class="value-text">{{ strokeWidth }} px</span>
                  </template>
                </div>
              </div>
            </el-tab-pane>

            <el-tab-pane label="图片水印" name="image">
              <div class="controls-stack">
                <div class="logo-upload-row">
                  <el-upload
                    :auto-upload="false"
                    :show-file-list="false"
                    accept="image/*,.heic,.heif,.tif,.tiff"
                    :on-change="handleLogoChange"
                  >
                    <el-button :icon="Upload">
                      {{ logoCanvas ? '更换水印图片' : '上传水印 Logo' }}
                    </el-button>
                  </el-upload>
                  <el-button v-if="logoCanvas" :icon="Delete" text type="danger" @click="clearLogo">
                    移除
                  </el-button>
                </div>

                <div v-if="logoPreviewDataUrl" class="logo-preview-box">
                  <img :src="logoPreviewDataUrl" alt="水印 Logo" class="logo-thumb checkerboard-bg" />
                  <span class="logo-filename">{{ logoName }}</span>
                </div>

                <div class="slider-row">
                  <span class="control-label">宽度比例</span>
                  <el-slider
                    v-model="imageScale"
                    :min="2"
                    :max="100"
                    class="flex-slider"
                  />
                  <span class="value-text">{{ imageScale }}%</span>
                </div>
              </div>
            </el-tab-pane>
          </el-tabs>

          <el-divider class="section-divider" />

          <div class="controls-stack">
            <div class="control-row">
              <span class="control-label">排版模式</span>
              <el-radio-group v-model="layoutMode" size="small">
                <el-radio-button value="single">九宫格</el-radio-button>
                <el-radio-button value="free">自由拖动</el-radio-button>
                <el-radio-button value="tile">平铺</el-radio-button>
              </el-radio-group>
            </div>

            <div v-if="layoutMode === 'single'" class="position-section">
              <span class="control-label">位置</span>
              <div class="position-grid">
                <el-button
                  v-for="cell in positionCells"
                  :key="cell.value"
                  size="small"
                  :type="position === cell.value ? 'primary' : 'default'"
                  @click="position = cell.value"
                >
                  {{ cell.label }}
                </el-button>
              </div>
            </div>

            <div v-if="layoutMode === 'free'" class="free-hint">
              在右侧预览图上直接拖动水印位置（当前：{{ Math.round(freeX * 100) }}%, {{ Math.round(freeY * 100) }}%）
            </div>

            <div class="slider-row">
              <span class="control-label">透明度</span>
              <el-slider v-model="opacity" :min="0" :max="100" class="flex-slider" />
              <span class="value-text">{{ opacity }}%</span>
            </div>

            <div class="slider-row">
              <span class="control-label">旋转角度</span>
              <el-slider v-model="rotation" :min="-90" :max="90" class="flex-slider" />
              <span class="value-text">{{ rotation }}°</span>
            </div>

            <div v-if="layoutMode === 'single'" class="slider-row">
              <span class="control-label">边距</span>
              <el-slider v-model="margin" :min="0" :max="maxMargin" class="flex-slider" />
              <span class="value-text">{{ margin }} px</span>
            </div>

            <template v-if="layoutMode === 'tile'">
              <div class="slider-row">
                <span class="control-label">水平间距</span>
                <el-slider v-model="gapX" :min="0" :max="maxGap" class="flex-slider" />
                <span class="value-text">{{ gapX }} px</span>
              </div>
              <div class="slider-row">
                <span class="control-label">垂直间距</span>
                <el-slider v-model="gapY" :min="0" :max="maxGap" class="flex-slider" />
                <span class="value-text">{{ gapY }} px</span>
              </div>
            </template>
          </div>
        </el-card>

        <div class="preview-panel">
          <div class="preview-stage checkerboard-bg">
            <canvas
              ref="previewCanvasRef"
              class="preview-canvas"
              :class="{
                'is-free': layoutMode === 'free',
                'is-dragging': isDraggingFree,
              }"
              @pointerdown="handlePreviewPointerDown"
              @pointermove="handlePreviewPointerMove"
              @pointerup="handlePreviewPointerUp"
              @pointercancel="handlePreviewPointerUp"
            />
          </div>
          <div class="preview-meta">
            <el-tag size="small" type="info" effect="plain">
              输出尺寸：{{ fileInfo.width }} × {{ fileInfo.height }} px
            </el-tag>
          </div>
        </div>
      </div>

      <DownloadBar
        :canvas="sourceCanvas"
        :render-canvas="renderFullRes"
        :revision="exportRevision"
        :filename="fileInfo.name"
        :default-format="defaultFormat"
      />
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

.workspace-grid {
  display: grid;
  grid-template-columns: minmax(300px, 380px) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

@media (max-width: 900px) {
  .workspace-grid {
    grid-template-columns: 1fr;
  }
}

.mark-tabs :deep(.el-tabs__header) {
  margin-bottom: 14px;
}

.controls-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.field-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.control-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.slider-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.control-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
  min-width: 56px;
}

.font-select {
  flex: 1;
  min-width: 140px;
}

.flex-slider {
  flex: 1;
  min-width: 100px;
}

.stroke-slider {
  flex: 1;
  min-width: 80px;
}

.value-text {
  min-width: 50px;
  text-align: right;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.logo-upload-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.logo-preview-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
}

.logo-thumb {
  width: 48px;
  height: 48px;
  object-fit: contain;
  border-radius: 6px;
  border: 1px solid var(--el-border-color-light);
}

.logo-filename {
  font-size: 13px;
  color: var(--el-text-color-regular);
  word-break: break-all;
}

.section-divider {
  margin: 16px 0;
}

.position-section {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.position-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  flex: 1;
}

.position-grid :deep(.el-button) {
  margin-left: 0;
}

.free-hint {
  font-size: 12px;
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
  padding: 8px 10px;
  border-radius: 6px;
}

.preview-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preview-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 300px;
  max-height: 68vh;
  padding: 16px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-light);
  overflow: hidden;
}

.preview-canvas {
  display: block;
  max-width: 100%;
  max-height: calc(68vh - 34px);
  width: auto;
  height: auto;
  object-fit: contain;
  user-select: none;
}

.preview-canvas.is-free {
  cursor: grab;
  touch-action: none;
}

.preview-canvas.is-free.is-dragging {
  cursor: grabbing;
}

.preview-meta {
  display: flex;
  justify-content: flex-end;
}
</style>
