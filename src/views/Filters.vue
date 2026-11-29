<script setup lang="ts">
import { RefreshLeft, View } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, nextTick, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import { formatBytes } from '@/core/download'
import { sourceFormatOf } from '@/core/encode'
import {
  applyAdjustments,
  DEFAULT_ADJUSTMENTS,
  PRESETS,
  toCssFilter,
  type Adjustments,
} from '@/core/filters'
import { getImageInfo, loadImage } from '@/core/load'
import { fitSize, resize } from '@/core/transform'
import type { ImageInfo, OutputFormat } from '@/core/types'
import { getToolByPath } from '@/router'

const PREVIEW_MAX_SIDE = 1600
const THUMB_MAX_SIDE = 120

interface SliderDef {
  key: keyof Adjustments
  label: string
  min: number
  max: number
  step: number
  unit: string
}

interface PresetThumb {
  name: string
  dataUrl: string
}

const sliderDefs: SliderDef[] = [
  { key: 'brightness', label: '亮度', min: 0, max: 200, step: 1, unit: '%' },
  { key: 'contrast', label: '对比度', min: 0, max: 200, step: 1, unit: '%' },
  { key: 'saturation', label: '饱和度', min: 0, max: 200, step: 1, unit: '%' },
  { key: 'hue', label: '色相', min: -180, max: 180, step: 1, unit: '°' },
  { key: 'blur', label: '模糊', min: 0, max: 20, step: 1, unit: 'px' },
  { key: 'grayscale', label: '灰度', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'sepia', label: '怀旧', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'invert', label: '反色', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'sharpen', label: '锐化', min: 0, max: 100, step: 1, unit: '%' },
  { key: 'vignette', label: '暗角', min: 0, max: 100, step: 1, unit: '%' },
]

const tool = getToolByPath('/filters')

const sourceCanvas = shallowRef<HTMLCanvasElement | null>(null)
const previewBaseCanvas = shallowRef<HTMLCanvasElement | null>(null)
const previewCanvasRef = ref<HTMLCanvasElement | null>(null)
const originalCanvasRef = ref<HTMLCanvasElement | null>(null)

const fileInfo = ref<ImageInfo | null>(null)
const loading = ref(false)
const defaultFormat = ref<OutputFormat>('png')

const adj = reactive<Adjustments>({ ...DEFAULT_ADJUSTMENTS })
const activePresetName = ref<string>('原图')
const presetThumbs = ref<PresetThumb[]>([])
const showingOriginal = ref(false)
const usingPixelPreview = ref(false)
const exportRevision = ref(0)

let debounceTimer: number | null = null

const needsPixelPass = computed(() => adj.sharpen > 0 || adj.vignette > 0)
const cssFilterString = computed(() => toCssFilter(adj))
const activeCanvasCssFilter = computed(() =>
  usingPixelPreview.value ? 'none' : cssFilterString.value,
)

function clearDebounce(): void {
  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

function drawCanvasTo(src: HTMLCanvasElement | null, target: HTMLCanvasElement | null): void {
  if (!src || !target) return
  if (target.width !== src.width || target.height !== src.height) {
    target.width = src.width
    target.height = src.height
  }
  const ctx = target.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, target.width, target.height)
  ctx.drawImage(src, 0, 0)
}

function renderPixelPreview(): void {
  const base = previewBaseCanvas.value
  const target = previewCanvasRef.value
  if (!base || !target) return
  const rendered = applyAdjustments(base, { ...adj })
  drawCanvasTo(rendered, target)
  usingPixelPreview.value = true
}

function syncPreview(): void {
  const base = previewBaseCanvas.value
  if (!base) return

  clearDebounce()
  if (!needsPixelPass.value) {
    if (usingPixelPreview.value) {
      drawCanvasTo(base, previewCanvasRef.value)
      usingPixelPreview.value = false
    }
    return
  }

  debounceTimer = window.setTimeout(() => {
    debounceTimer = null
    renderPixelPreview()
  }, 150)
}

function buildPresetThumbnails(src: HTMLCanvasElement): PresetThumb[] {
  const fitted = fitSize(src.width, src.height, {
    width: THUMB_MAX_SIDE,
    height: THUMB_MAX_SIDE,
    keepRatio: true,
  })
  const thumbBase =
    src.width > THUMB_MAX_SIDE || src.height > THUMB_MAX_SIDE
      ? resize(src, fitted.width, fitted.height)
      : src

  return PRESETS.map((preset) => {
    const merged: Adjustments = { ...DEFAULT_ADJUSTMENTS, ...preset.values }
    const rendered = applyAdjustments(thumbBase, merged)
    return {
      name: preset.name,
      dataUrl: rendered.toDataURL('image/png'),
    }
  })
}

function applyPreset(name: string): void {
  const found = PRESETS.find((p) => p.name === name)
  if (!found) return
  Object.assign(adj, DEFAULT_ADJUSTMENTS, found.values)
  activePresetName.value = name
}

function resetSingle(key: keyof Adjustments): void {
  adj[key] = DEFAULT_ADJUSTMENTS[key]
  activePresetName.value = ''
}

function resetAll(): void {
  Object.assign(adj, DEFAULT_ADJUSTMENTS)
  activePresetName.value = '原图'
}

function handleSliderInput(key: keyof Adjustments, value: number | number[]): void {
  adj[key] = Array.isArray(value) ? (value[0] ?? DEFAULT_ADJUSTMENTS[key]) : value
  activePresetName.value = ''
}

function isModified(key: keyof Adjustments): boolean {
  return adj[key] !== DEFAULT_ADJUSTMENTS[key]
}

function startCompare(): void {
  showingOriginal.value = true
}

function endCompare(): void {
  showingOriginal.value = false
}

function renderFullRes(): HTMLCanvasElement | null {
  const src = sourceCanvas.value
  if (!src) return null
  return applyAdjustments(src, { ...adj })
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  loading.value = true
  clearDebounce()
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
    Object.assign(adj, DEFAULT_ADJUSTMENTS)
    activePresetName.value = '原图'
    usingPixelPreview.value = false
    showingOriginal.value = false
    presetThumbs.value = buildPresetThumbnails(previewBase)

    await nextTick()
    drawCanvasTo(previewBase, previewCanvasRef.value)
    drawCanvasTo(previewBase, originalCanvasRef.value)
  } catch (err) {
    const msg = err instanceof Error ? err.message : '图片加载失败'
    ElMessage.error(msg)
  } finally {
    loading.value = false
  }
}

function handleRechoose(): void {
  clearDebounce()
  sourceCanvas.value = null
  previewBaseCanvas.value = null
  fileInfo.value = null
  presetThumbs.value = []
  showingOriginal.value = false
}

watch(
  () => ({ ...adj }),
  () => {
    exportRevision.value++
    if (!previewBaseCanvas.value) return
    syncPreview()
  },
  { deep: true },
)

onUnmounted(() => {
  clearDebounce()
})
</script>

<template>
  <div class="tool-page filters-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '滤镜调色' }}</h1>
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

      <el-card shadow="never" class="presets-card">
        <div class="presets-strip">
          <button
            v-for="item in presetThumbs"
            :key="item.name"
            type="button"
            class="preset-item"
            :class="{ 'is-active': activePresetName === item.name }"
            @click="applyPreset(item.name)"
          >
            <img :src="item.dataUrl" :alt="item.name" class="preset-thumb checkerboard-bg" />
            <span class="preset-name">{{ item.name }}</span>
          </button>
        </div>
      </el-card>

      <div class="workspace-grid">
        <el-card shadow="never" class="controls-card">
          <div class="controls-header">
            <span class="section-title">参数微调</span>
            <el-button size="small" @click="resetAll">全部重置</el-button>
          </div>

          <div class="sliders-stack">
            <div v-for="def in sliderDefs" :key="def.key" class="slider-item">
              <div class="slider-top">
                <span class="slider-label">{{ def.label }}</span>
                <div class="slider-right">
                  <span class="slider-value">{{ adj[def.key] }}{{ def.unit }}</span>
                  <el-button
                    link
                    type="primary"
                    size="small"
                    :disabled="!isModified(def.key)"
                    @click="resetSingle(def.key)"
                  >
                    重置
                  </el-button>
                </div>
              </div>
              <el-slider
                :model-value="adj[def.key]"
                :min="def.min"
                :max="def.max"
                :step="def.step"
                :show-tooltip="false"
                @update:model-value="(v) => handleSliderInput(def.key, v)"
              />
            </div>
          </div>
        </el-card>

        <div class="preview-panel">
          <div class="preview-toolbar">
            <el-button
              :icon="View"
              :type="showingOriginal ? 'primary' : 'default'"
              @pointerdown="startCompare"
              @pointerup="endCompare"
              @pointercancel="endCompare"
              @pointerleave="endCompare"
              @keydown.space.prevent="startCompare"
              @keyup.space="endCompare"
              @keydown.enter.prevent="startCompare"
              @keyup.enter="endCompare"
            >
              按住查看原图
            </el-button>
            <el-tag size="small" type="info" effect="plain">
              {{ showingOriginal ? '原图' : activePresetName || '自定义' }}
            </el-tag>
          </div>

          <div class="preview-stage checkerboard-bg">
            <canvas
              ref="previewCanvasRef"
              class="preview-canvas"
              :class="{ 'is-hidden': showingOriginal }"
              :style="{ filter: activeCanvasCssFilter }"
            />
            <canvas
              ref="originalCanvasRef"
              class="preview-canvas"
              :class="{ 'is-hidden': !showingOriginal }"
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

.presets-strip {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 4px;
}

.preset-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border-radius: 8px;
  border: 2px solid transparent;
  background: transparent;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.preset-item:hover {
  background-color: var(--el-fill-color-light);
}

.preset-item.is-active {
  border-color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}

.preset-thumb {
  width: 78px;
  height: 58px;
  object-fit: cover;
  border-radius: 5px;
  display: block;
}

.preset-name {
  font-size: 12px;
  color: var(--el-text-color-primary);
}

.workspace-grid {
  display: grid;
  grid-template-columns: minmax(280px, 340px) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

@media (max-width: 900px) {
  .workspace-grid {
    grid-template-columns: 1fr;
  }
}

.controls-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.sliders-stack {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.slider-item {
  display: flex;
  flex-direction: column;
}

.slider-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
}

.slider-label {
  color: var(--el-text-color-regular);
}

.slider-right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.slider-value {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.preview-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.preview-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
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

.preview-canvas.is-hidden {
  display: none;
}

.preview-meta {
  display: flex;
  justify-content: flex-end;
}
</style>
