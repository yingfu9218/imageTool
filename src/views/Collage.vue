<script setup lang="ts">
import { Delete, Plus, Rank, RefreshLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, markRaw, onUnmounted, ref, shallowRef, watch } from 'vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import ImagePreview from '@/components/ImagePreview.vue'
import {
  computeLayout,
  renderCollage,
  type CollageLayout,
  type CollageMode,
  type CollageTemplate,
} from '@/core/collage'
import { loadImage } from '@/core/load'
import { fitSize, resize } from '@/core/transform'
import { getToolByPath } from '@/router'

interface CollageItem {
  id: number
  name: string
  width: number
  height: number
  thumbDataUrl: string
  canvas: HTMLCanvasElement
}

const MAX_IMAGES = 9
const THUMB_MAX_SIDE = 120
const PREVIEW_MAX_SIDE = 1200

const templateOptions: { value: CollageTemplate; label: string }[] = [
  { value: '2-lr', label: '2 左右' },
  { value: '3-l1r2', label: '3 左一右二' },
  { value: '4-grid', label: '4 田字' },
  { value: '9-grid', label: '9 九宫格' },
]

const tool = getToolByPath('/collage')

const items = ref<CollageItem[]>([])
const loading = ref(false)
const addMoreInputRef = ref<HTMLInputElement | null>(null)

// Layout & style options
const mode = ref<CollageMode>('grid')
const columns = ref(2)
const template = ref<CollageTemplate>('4-grid')
const gap = ref(12)
const padding = ref(16)
const background = ref<string | null>('#ffffff')
const borderRadius = ref(0)
const unifySize = ref(true)
const cellWidth = ref(600)

// Drag & drop reorder state
const draggingIndex = ref<number | null>(null)
const dragOverIndex = ref<number | null>(null)

const previewCanvas = shallowRef<HTMLCanvasElement | null>(null)
const exportRevision = ref(0)

let nextId = 1
let rafId: number | null = null
let isUnmounted = false

const fullLayout = computed<CollageLayout>(() =>
  computeLayout(
    items.value.map((item) => ({ w: item.width, h: item.height })),
    {
      mode: mode.value,
      columns: columns.value,
      template: template.value,
      gap: gap.value,
      padding: padding.value,
      unifySize: unifySize.value,
      cellWidth: cellWidth.value,
    },
  ),
)

const canRender = computed(() => items.value.length >= 2)

function makeThumbDataUrl(canvas: HTMLCanvasElement): string {
  const needsScale = canvas.width > THUMB_MAX_SIDE || canvas.height > THUMB_MAX_SIDE
  if (!needsScale) return canvas.toDataURL('image/png')
  const fitted = fitSize(canvas.width, canvas.height, {
    width: THUMB_MAX_SIDE,
    height: THUMB_MAX_SIDE,
    keepRatio: true,
  })
  const thumb = resize(canvas, fitted.width, fitted.height)
  const url = thumb.toDataURL('image/png')
  thumb.width = 0
  thumb.height = 0
  return url
}

async function addFiles(files: File[]): Promise<void> {
  if (files.length === 0) return
  const remaining = MAX_IMAGES - items.value.length
  if (remaining <= 0) {
    ElMessage.warning(`最多支持拼接 ${MAX_IMAGES} 张图片`)
    return
  }

  let accepted = files
  if (files.length > remaining) {
    accepted = files.slice(0, remaining)
    ElMessage.warning(`最多支持 ${MAX_IMAGES} 张图片，已忽略超出部分`)
  }

  loading.value = true
  try {
    for (const file of accepted) {
      if (isUnmounted) return
      try {
        const canvas = await loadImage(file)
        if (isUnmounted) {
          canvas.width = 0
          canvas.height = 0
          return
        }
        items.value.push({
          id: nextId++,
          name: file.name,
          width: canvas.width,
          height: canvas.height,
          thumbDataUrl: makeThumbDataUrl(canvas),
          canvas: markRaw(canvas),
        })
      } catch (err) {
        const msg = err instanceof Error ? err.message : `${file.name} 加载失败`
        ElMessage.error(msg)
      }
    }
  } finally {
    if (!isUnmounted) {
      loading.value = false
    }
  }
}

function handleDropzoneFiles(files: File[]): void {
  void addFiles(files)
}

function triggerAddMore(): void {
  addMoreInputRef.value?.click()
}

function handleAddMoreChange(event: Event): void {
  const input = event.target as HTMLInputElement
  if (input.files && input.files.length > 0) {
    void addFiles(Array.from(input.files))
  }
  input.value = ''
}

function handleRemove(index: number): void {
  const removed = items.value[index]
  if (removed) {
    removed.canvas.width = 0
    removed.canvas.height = 0
  }
  items.value.splice(index, 1)
}

function handleClearAll(): void {
  for (const item of items.value) {
    item.canvas.width = 0
    item.canvas.height = 0
  }
  items.value = []
  previewCanvas.value = null
}

function handleDragStart(index: number, event: DragEvent): void {
  draggingIndex.value = index
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(index))
  }
}

function handleDragOver(index: number, event: DragEvent): void {
  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move'
  }
  dragOverIndex.value = index
}

function handleDrop(targetIndex: number, event: DragEvent): void {
  event.preventDefault()
  const fromIndex = draggingIndex.value
  draggingIndex.value = null
  dragOverIndex.value = null
  if (fromIndex === null || fromIndex === targetIndex) return
  if (fromIndex < 0 || fromIndex >= items.value.length) return
  const list = [...items.value]
  const [moved] = list.splice(fromIndex, 1)
  if (!moved) return
  list.splice(targetIndex, 0, moved)
  items.value = list
}

function handleDragEnd(): void {
  draggingIndex.value = null
  dragOverIndex.value = null
}

function renderPreviewNow(): void {
  if (!canRender.value) {
    previewCanvas.value = null
    return
  }

  const layout = fullLayout.value
  const maxDim = Math.max(layout.width, layout.height)
  const scale = maxDim > PREVIEW_MAX_SIDE ? PREVIEW_MAX_SIDE / maxDim : 1

  const previewLayout: CollageLayout =
    scale < 1
      ? {
          width: Math.max(1, Math.round(layout.width * scale)),
          height: Math.max(1, Math.round(layout.height * scale)),
          scaledDown: layout.scaledDown,
          cells: layout.cells.map((cell) => ({
            index: cell.index,
            x: cell.x * scale,
            y: cell.y * scale,
            w: Math.max(1, cell.w * scale),
            h: Math.max(1, cell.h * scale),
          })),
        }
      : layout

  const canvases = items.value.map((item) => item.canvas)
  const rendered = renderCollage(canvases, previewLayout, {
    background: background.value || '#ffffff',
    borderRadius: borderRadius.value * scale,
  })
  previewCanvas.value = rendered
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
  if (!canRender.value) return null
  const canvases = items.value.map((item) => item.canvas)
  return renderCollage(canvases, fullLayout.value, {
    background: background.value || '#ffffff',
    borderRadius: borderRadius.value,
  })
}

watch(
  [
    () => items.value.map((i) => i.id).join(','),
    mode,
    columns,
    template,
    gap,
    padding,
    background,
    borderRadius,
    unifySize,
    cellWidth,
  ],
  () => {
    schedulePreviewRender()
  },
)

onUnmounted(() => {
  isUnmounted = true
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId)
    rafId = null
  }
  for (const item of items.value) {
    item.canvas.width = 0
    item.canvas.height = 0
  }
})
</script>

<template>
  <div class="tool-page collage-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '拼图' }}</h1>
        <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
      </div>

      <div v-if="items.length > 0" class="top-actions">
        <input
          ref="addMoreInputRef"
          type="file"
          multiple
          accept="image/*,.heic,.heif,.tif,.tiff"
          class="hidden-input"
          @change="handleAddMoreChange"
        />
        <el-button
          :icon="Plus"
          :disabled="items.length >= MAX_IMAGES || loading"
          @click="triggerAddMore"
        >
          添加图片（{{ items.length }}/{{ MAX_IMAGES }}）
        </el-button>
        <el-button :icon="RefreshLeft" :disabled="loading" @click="handleClearAll">
          清空重选
        </el-button>
      </div>
    </div>

    <ImageDropzone v-if="items.length === 0 && !loading" multiple @files="handleDropzoneFiles" />

    <el-card v-if="loading && items.length === 0" shadow="never" class="loading-card">
      <div class="loading-text">正在本地解码图片，请稍候…</div>
    </el-card>

    <template v-if="items.length > 0">
      <el-card shadow="never" class="thumbs-card">
        <template #header>
          <div class="card-header-row">
            <span class="card-title">已选图片（{{ items.length }} / {{ MAX_IMAGES }}）</span>
            <span class="hint-text">拖动缩略图卡片可调整拼接顺序</span>
          </div>
        </template>

        <div class="thumb-list">
          <div
            v-for="(item, index) in items"
            :key="item.id"
            class="thumb-card"
            :class="{
              'is-dragging': draggingIndex === index,
              'is-drag-over': dragOverIndex === index && draggingIndex !== index,
            }"
            draggable="true"
            @dragstart="handleDragStart(index, $event)"
            @dragover="handleDragOver(index, $event)"
            @drop="handleDrop(index, $event)"
            @dragend="handleDragEnd"
          >
            <div class="thumb-badge">
              <el-icon :size="12"><Rank /></el-icon>
              <span>{{ index + 1 }}</span>
            </div>
            <img :src="item.thumbDataUrl" :alt="item.name" class="thumb-img checkerboard-bg" />
            <div class="thumb-meta">
              <span class="thumb-name" :title="item.name">{{ item.name }}</span>
              <span class="thumb-dims">{{ item.width }}×{{ item.height }}</span>
            </div>
            <el-button
              class="thumb-remove"
              size="small"
              type="danger"
              circle
              :icon="Delete"
              aria-label="移除图片"
              @click="handleRemove(index)"
            />
          </div>
        </div>
      </el-card>

      <el-alert
        v-if="items.length < 2"
        type="info"
        :closable="false"
        show-icon
        title="请至少上传 2 张图片（最多 9 张）以生成拼图。"
      />

      <el-card shadow="never" class="controls-card">
        <div class="controls-stack">
          <div class="control-row">
            <span class="control-label">拼图布局</span>
            <el-radio-group v-model="mode" size="small">
              <el-radio-button value="horizontal">横向拼接</el-radio-button>
              <el-radio-button value="vertical">纵向拼接</el-radio-button>
              <el-radio-button value="grid">网格</el-radio-button>
              <el-radio-button value="template">模板</el-radio-button>
            </el-radio-group>

            <div v-if="mode === 'grid'" class="control-item">
              <span class="control-label">列数</span>
              <el-select v-model="columns" size="small" class="cols-select">
                <el-option :value="2" label="2 列" />
                <el-option :value="3" label="3 列" />
                <el-option :value="4" label="4 列" />
              </el-select>
            </div>

            <div v-if="mode === 'template'" class="control-item">
              <span class="control-label">选择模板</span>
              <el-radio-group v-model="template" size="small">
                <el-radio-button
                  v-for="opt in templateOptions"
                  :key="opt.value"
                  :value="opt.value"
                >
                  {{ opt.label }}
                </el-radio-button>
              </el-radio-group>
            </div>
          </div>

          <div class="control-row">
            <div class="slider-inline">
              <span class="control-label">间距</span>
              <el-slider v-model="gap" :min="0" :max="50" class="inline-slider" />
              <span class="value-text">{{ gap }} px</span>
            </div>

            <div class="slider-inline">
              <span class="control-label">外边距</span>
              <el-slider v-model="padding" :min="0" :max="100" class="inline-slider" />
              <span class="value-text">{{ padding }} px</span>
            </div>

            <div class="slider-inline">
              <span class="control-label">圆角</span>
              <el-slider v-model="borderRadius" :min="0" :max="50" class="inline-slider" />
              <span class="value-text">{{ borderRadius }} px</span>
            </div>
          </div>

          <div class="control-row">
            <div class="control-item">
              <span class="control-label">背景色</span>
              <el-color-picker v-model="background" />
            </div>

            <el-checkbox
              v-if="mode === 'horizontal' || mode === 'vertical'"
              v-model="unifySize"
            >
              统一尺寸（{{ mode === 'horizontal' ? '对齐高度' : '对齐宽度' }}）
            </el-checkbox>

            <div v-else class="control-item">
              <span class="control-label">单元格宽度</span>
              <el-input-number
                v-model="cellWidth"
                :min="100"
                :max="4096"
                :step="50"
                :precision="0"
                controls-position="right"
                class="cell-width-input"
              />
              <span class="hint-text">px</span>
            </div>

            <el-tag v-if="canRender" size="small" type="info" effect="plain" class="size-tag">
              输出尺寸：{{ fullLayout.width }} × {{ fullLayout.height }} px
            </el-tag>
          </div>
        </div>
      </el-card>

      <el-alert
        v-if="canRender && fullLayout.scaledDown"
        type="warning"
        :closable="false"
        show-icon
        title="拼图原始尺寸超过单边 16384 px 上限，已自动按比例等比缩小以保证顺利导出。"
      />

      <template v-if="canRender && previewCanvas">
        <ImagePreview :canvas="previewCanvas" />

        <DownloadBar
          :canvas="previewCanvas"
          :render-canvas="renderFullRes"
          :revision="exportRevision"
          filename="collage.png"
          default-format="png"
          :background="background || '#ffffff'"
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

.top-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.hidden-input {
  display: none;
}

.loading-card {
  text-align: center;
}

.loading-text {
  padding: 32px 0;
  color: var(--el-text-color-secondary);
}

.card-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.card-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.hint-text {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.thumb-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  gap: 12px;
}

.thumb-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color);
  cursor: grab;
  transition:
    border-color 0.2s ease,
    opacity 0.2s ease,
    transform 0.15s ease;
}

.thumb-card:active {
  cursor: grabbing;
}

.thumb-card.is-dragging {
  opacity: 0.45;
}

.thumb-card.is-drag-over {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 2px var(--el-color-primary-light-7);
}

.thumb-badge {
  position: absolute;
  top: 6px;
  left: 6px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.6);
  color: #ffffff;
  font-size: 11px;
  z-index: 2;
}

.thumb-remove {
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 2;
}

.thumb-img {
  width: 100%;
  aspect-ratio: 1 / 1;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid var(--el-border-color-lighter);
}

.thumb-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.thumb-name {
  font-size: 12px;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.thumb-dims {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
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
  gap: 14px;
}

.control-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.control-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}

.cols-select {
  width: 92px;
}

.cell-width-input {
  width: 130px;
}

.slider-inline {
  display: flex;
  align-items: center;
  gap: 10px;
}

.inline-slider {
  width: 130px;
}

.value-text {
  min-width: 44px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.size-tag {
  margin-left: auto;
}
</style>
