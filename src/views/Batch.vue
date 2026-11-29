<script setup lang="ts">
import {
  Close,
  Delete,
  Download,
  FolderOpened,
  Plus,
  VideoPlay,
} from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, markRaw, onUnmounted, reactive, ref } from 'vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import {
  createDefaultPipeline,
  renderFilename,
  runPipeline,
  stripExtension,
  uniqueName,
  type BatchOutputFormat,
  type BatchPipeline,
} from '@/core/batch'
import { compressToTarget, type LossyFormat } from '@/core/compress'
import { downloadBlob, formatBytes } from '@/core/download'
import { encodeCanvas, extOf, sourceFormatOf } from '@/core/encode'
import { PRESETS } from '@/core/filters'
import { getImageInfo, loadImage } from '@/core/load'
import { fitSize, resize } from '@/core/transform'
import type { OutputFormat } from '@/core/types'
import type { WatermarkPosition } from '@/core/watermark'
import { getToolByPath } from '@/router'

type BatchItemStatus = 'pending' | 'processing' | 'done' | 'error' | 'cancelled'

interface BatchFileItem {
  id: number
  file: File
  name: string
  size: number
  width: number | null
  height: number | null
  thumbDataUrl: string
  status: BatchItemStatus
  errorMsg: string
  outputBlob: Blob | null
  outputSize: number | null
  outputName: string
  outputWidth: number | null
  outputHeight: number | null
}

const THUMB_MAX_SIDE = 96

const tool = getToolByPath('/batch')

const outputFormatOptions: { label: string; value: BatchOutputFormat }[] = [
  { label: '保持原格式', value: 'original' },
  { label: 'JPG', value: 'jpeg' },
  { label: 'PNG', value: 'png' },
  { label: 'WebP', value: 'webp' },
  { label: 'AVIF', value: 'avif' },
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

const items = ref<BatchFileItem[]>([])
const pipeline = reactive<BatchPipeline>(createDefaultPipeline())
const expandedSteps = ref<string[]>(['output'])

const processing = ref(false)
const cancelRequested = ref(false)
const processedCount = ref(0)
const totalToProcess = ref(0)
const zipping = ref(false)
const addMoreInputRef = ref<HTMLInputElement | null>(null)

let nextItemId = 1
let activeRunId = 0
let isUnmounted = false

const progressPercent = computed(() => {
  if (totalToProcess.value <= 0) return 0
  return Math.min(100, Math.round((processedCount.value / totalToProcess.value) * 100))
})

const doneItems = computed(() =>
  items.value.filter((item) => item.status === 'done' && item.outputBlob !== null),
)

const watermarkOpacityPct = computed({
  get: () => Math.round(pipeline.watermark.opacity * 100),
  set: (val: number) => {
    pipeline.watermark.opacity = Math.min(1, Math.max(0, val / 100))
  },
})

const outputQualityPct = computed({
  get: () => Math.round(pipeline.output.quality * 100),
  set: (val: number) => {
    pipeline.output.quality = Math.min(1, Math.max(0.01, val / 100))
  },
})

const isLossyOutput = computed(() => pipeline.output.format !== 'png')

function resolveOutputFormat(file: File, setting: BatchOutputFormat): OutputFormat {
  if (setting === 'original') {
    return sourceFormatOf(file.type, file.name)
  }
  return setting
}

function estimateDimensions(w: number, h: number): { w: number; h: number } {
  let outW = w
  let outH = h
  if (pipeline.resize.enabled) {
    const step = pipeline.resize
    const fitOpts =
      step.mode === 'percent'
        ? { percent: Math.max(1, step.percent), keepRatio: true }
        : {
            width: step.maxWidth && step.maxWidth > 0 ? step.maxWidth : undefined,
            height: step.maxHeight && step.maxHeight > 0 ? step.maxHeight : undefined,
            keepRatio: step.keepRatio,
          }
    const fitted = fitSize(outW, outH, fitOpts)
    const skip = step.onlyShrink && (fitted.width > outW || fitted.height > outH)
    if (!skip) {
      outW = fitted.width
      outH = fitted.height
    }
  }
  if (
    pipeline.rotate.enabled &&
    (pipeline.rotate.degrees === 90 || pipeline.rotate.degrees === 270)
  ) {
    const tmp = outW
    outW = outH
    outH = tmp
  }
  return { w: outW, h: outH }
}

const firstFilenamePreview = computed(() => {
  const first = items.value[0]
  if (!first) return ''
  const fmt = resolveOutputFormat(first.file, pipeline.output.format)
  const dims = estimateDimensions(first.width ?? 1920, first.height ?? 1080)
  return renderFilename(pipeline.output.filenameTemplate, {
    name: stripExtension(first.name),
    index: 1,
    w: dims.w,
    h: dims.h,
    ext: extOf(fmt),
  })
})

function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0)
  })
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0
  canvas.height = 0
}

function makeThumbnailDataUrl(src: HTMLCanvasElement): string {
  const fitted = fitSize(src.width, src.height, {
    width: THUMB_MAX_SIDE,
    height: THUMB_MAX_SIDE,
    keepRatio: true,
  })
  const needsScale = src.width > THUMB_MAX_SIDE || src.height > THUMB_MAX_SIDE
  const thumbCanvas = needsScale ? resize(src, fitted.width, fitted.height) : src
  const dataUrl = thumbCanvas.toDataURL('image/png')
  if (needsScale) {
    releaseCanvas(thumbCanvas)
  }
  return dataUrl
}

async function generateThumbnailsFor(newItems: BatchFileItem[]): Promise<void> {
  for (const item of newItems) {
    if (isUnmounted) return
    if (!items.value.some((existing) => existing.id === item.id)) continue
    try {
      const decoded = await loadImage(item.file)
      if (isUnmounted) {
        releaseCanvas(decoded)
        return
      }
      const info = getImageInfo(item.file, decoded)
      item.width = info.width
      item.height = info.height
      item.thumbDataUrl = makeThumbnailDataUrl(decoded)
      releaseCanvas(decoded)
    } catch {
      // Keep placeholder thumbnail; error will surface during processing if unreadable
    }
    await yieldMacrotask()
  }
}

function appendFiles(files: File[]): void {
  if (files.length === 0) return
  const additions: BatchFileItem[] = files.map((file) =>
    reactive<BatchFileItem>({
      id: nextItemId++,
      file: markRaw(file),
      name: file.name,
      size: file.size,
      width: null,
      height: null,
      thumbDataUrl: '',
      status: 'pending',
      errorMsg: '',
      outputBlob: null,
      outputSize: null,
      outputName: '',
      outputWidth: null,
      outputHeight: null,
    }),
  )
  items.value.push(...additions)
  void generateThumbnailsFor(additions)
}

function handleDropzoneFiles(files: File[]): void {
  appendFiles(files)
}

function triggerAddMore(): void {
  addMoreInputRef.value?.click()
}

function handleAddMoreChange(event: Event): void {
  const input = event.target as HTMLInputElement
  if (input.files && input.files.length > 0) {
    appendFiles(Array.from(input.files))
  }
  input.value = ''
}

function handleRemoveItem(id: number): void {
  if (processing.value) return
  items.value = items.value.filter((item) => item.id !== id)
}

function handleClearAll(): void {
  if (processing.value) return
  activeRunId++
  items.value = []
  processedCount.value = 0
  totalToProcess.value = 0
}

function handleStepToggle(stepKey: string, enabled: boolean): void {
  if (enabled && !expandedSteps.value.includes(stepKey)) {
    expandedSteps.value = [...expandedSteps.value, stepKey]
  }
}

function handleCancel(): void {
  if (!processing.value) return
  cancelRequested.value = true
}

function snapshotPipeline(): BatchPipeline {
  return {
    resize: { ...pipeline.resize },
    rotate: { ...pipeline.rotate },
    filter: { ...pipeline.filter },
    watermark: { ...pipeline.watermark },
    output: { ...pipeline.output },
  }
}

async function handleStartProcess(): Promise<void> {
  if (processing.value || items.value.length === 0) return
  processing.value = true
  cancelRequested.value = false
  const runId = ++activeRunId
  const snap = snapshotPipeline()
  const usedNames = new Set<string>()

  const queue = [...items.value]
  totalToProcess.value = queue.length
  processedCount.value = 0

  for (const item of queue) {
    item.status = 'pending'
    item.errorMsg = ''
    item.outputBlob = null
    item.outputSize = null
    item.outputName = ''
    item.outputWidth = null
    item.outputHeight = null
  }

  let completed = 0
  try {
    for (let i = 0; i < queue.length; i++) {
      if (isUnmounted || runId !== activeRunId) break
      const item = queue[i]!
      if (cancelRequested.value) {
        item.status = 'cancelled'
        continue
      }

      item.status = 'processing'
      await yieldMacrotask()

      let decoded: HTMLCanvasElement | null = null
      let processed: HTMLCanvasElement | null = null

      try {
        decoded = await loadImage(item.file)
        if (isUnmounted || runId !== activeRunId) {
          releaseCanvas(decoded)
          break
        }
        if (item.width === null || item.height === null) {
          const info = getImageInfo(item.file, decoded)
          item.width = info.width
          item.height = info.height
          if (!item.thumbDataUrl) {
            item.thumbDataUrl = makeThumbnailDataUrl(decoded)
          }
        }

        processed = runPipeline(decoded, snap)
        releaseCanvas(decoded)
        decoded = null

        const outW = processed.width
        const outH = processed.height
        const targetFormat = resolveOutputFormat(item.file, snap.output.format)

        let blob: Blob
        if (targetFormat === 'png') {
          blob = await encodeCanvas(processed, { format: 'png' })
        } else if (snap.output.mode === 'target') {
          const targetBytes = Math.max(1, snap.output.targetKB) * 1024
          const res = await compressToTarget(
            processed,
            targetFormat as LossyFormat,
            targetBytes,
          )
          blob = res.blob
        } else {
          blob = await encodeCanvas(processed, {
            format: targetFormat,
            quality: snap.output.quality,
          })
        }

        releaseCanvas(processed)
        processed = null

        if (isUnmounted || runId !== activeRunId) break

        const rawName = renderFilename(snap.output.filenameTemplate, {
          name: stripExtension(item.name),
          index: i + 1,
          w: outW,
          h: outH,
          ext: extOf(targetFormat),
        })
        const finalName = uniqueName(rawName, usedNames)

        item.outputBlob = markRaw(blob)
        item.outputSize = blob.size
        item.outputName = finalName
        item.outputWidth = outW
        item.outputHeight = outH
        item.status = 'done'
        completed++
      } catch (err) {
        if (decoded) releaseCanvas(decoded)
        if (processed) releaseCanvas(processed)
        if (isUnmounted || runId !== activeRunId) break
        item.status = 'error'
        item.errorMsg = err instanceof Error ? err.message : '处理失败'
      }

      processedCount.value = i + 1
      await yieldMacrotask()
    }

    if (!isUnmounted && runId === activeRunId) {
      if (cancelRequested.value) {
        ElMessage.info(`已取消批量处理，已完成 ${completed} 张`)
      } else {
        ElMessage.success(`批量处理完成，共成功 ${completed} / ${queue.length} 张`)
      }
    }
  } finally {
    if (!isUnmounted && runId === activeRunId) {
      processing.value = false
      cancelRequested.value = false
    }
  }
}

function handleDownloadOne(item: BatchFileItem): void {
  if (!item.outputBlob) return
  downloadBlob(item.outputBlob, item.outputName || item.name)
}

async function handleDownloadAll(): Promise<void> {
  if (zipping.value || doneItems.value.length === 0) return
  zipping.value = true
  try {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    const used = new Set<string>()
    for (const item of doneItems.value) {
      if (!item.outputBlob) continue
      const entryName = uniqueName(item.outputName || item.name, used)
      zip.file(entryName, item.outputBlob)
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' })
    downloadBlob(zipBlob, 'images_batch.zip')
    ElMessage.success(`已打包下载 ${doneItems.value.length} 张图片（${formatBytes(zipBlob.size)}）`)
  } catch (err) {
    const msg = err instanceof Error ? err.message : '打包下载失败'
    ElMessage.error(msg)
  } finally {
    zipping.value = false
  }
}

onUnmounted(() => {
  isUnmounted = true
  activeRunId++
})
</script>

<template>
  <div class="tool-page batch-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '批量处理' }}</h1>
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
        <el-button :icon="Plus" :disabled="processing" @click="triggerAddMore">
          添加图片
        </el-button>
        <el-button :icon="Delete" :disabled="processing" @click="handleClearAll">
          清空
        </el-button>
      </div>
    </div>

    <ImageDropzone v-if="items.length === 0" multiple @files="handleDropzoneFiles" />

    <template v-if="items.length > 0">
      <el-card shadow="never" class="pipeline-card">
        <template #header>
          <div class="card-header-row">
            <span class="card-title">处理流水线（顺序：缩放 → 旋转 → 滤镜 → 水印 → 输出）</span>
          </div>
        </template>

        <el-collapse v-model="expandedSteps" class="pipeline-collapse">
          <!-- 1. 缩放 -->
          <el-collapse-item name="resize">
            <template #title>
              <div class="step-header" @click.stop>
                <el-switch
                  v-model="pipeline.resize.enabled"
                  :disabled="processing"
                  @change="(v) => handleStepToggle('resize', Boolean(v))"
                />
                <span class="step-name">1. 缩放</span>
                <el-tag
                  size="small"
                  :type="pipeline.resize.enabled ? 'primary' : 'info'"
                  effect="plain"
                >
                  {{ pipeline.resize.enabled ? '已启用' : '未启用' }}
                </el-tag>
              </div>
            </template>

            <div class="step-body">
              <div class="control-row">
                <span class="control-label">模式</span>
                <el-radio-group v-model="pipeline.resize.mode" size="small" :disabled="processing">
                  <el-radio-button value="max">按最大宽高</el-radio-button>
                  <el-radio-button value="percent">按百分比</el-radio-button>
                </el-radio-group>
                <el-checkbox v-model="pipeline.resize.onlyShrink" :disabled="processing">
                  仅缩小不放大
                </el-checkbox>
              </div>

              <div v-if="pipeline.resize.mode === 'max'" class="control-row">
                <div class="control-item">
                  <span class="control-label">最大宽度</span>
                  <el-input-number
                    v-model="pipeline.resize.maxWidth"
                    :min="0"
                    :max="16384"
                    :step="100"
                    :precision="0"
                    controls-position="right"
                    :disabled="processing"
                    class="num-input"
                  />
                  <span class="hint-text">px（0 不限）</span>
                </div>
                <div class="control-item">
                  <span class="control-label">最大高度</span>
                  <el-input-number
                    v-model="pipeline.resize.maxHeight"
                    :min="0"
                    :max="16384"
                    :step="100"
                    :precision="0"
                    controls-position="right"
                    :disabled="processing"
                    class="num-input"
                  />
                  <span class="hint-text">px（0 不限）</span>
                </div>
                <el-checkbox v-model="pipeline.resize.keepRatio" :disabled="processing">
                  保持宽高比
                </el-checkbox>
              </div>

              <div v-else class="control-row">
                <span class="control-label">缩放比例</span>
                <el-input-number
                  v-model="pipeline.resize.percent"
                  :min="1"
                  :max="400"
                  :step="10"
                  :precision="0"
                  controls-position="right"
                  :disabled="processing"
                  class="num-input"
                />
                <span class="hint-text">%</span>
              </div>
            </div>
          </el-collapse-item>

          <!-- 2. 旋转 -->
          <el-collapse-item name="rotate">
            <template #title>
              <div class="step-header" @click.stop>
                <el-switch
                  v-model="pipeline.rotate.enabled"
                  :disabled="processing"
                  @change="(v) => handleStepToggle('rotate', Boolean(v))"
                />
                <span class="step-name">2. 旋转与翻转</span>
                <el-tag
                  size="small"
                  :type="pipeline.rotate.enabled ? 'primary' : 'info'"
                  effect="plain"
                >
                  {{ pipeline.rotate.enabled ? '已启用' : '未启用' }}
                </el-tag>
              </div>
            </template>

            <div class="step-body">
              <div class="control-row">
                <span class="control-label">顺时针旋转</span>
                <el-radio-group
                  v-model="pipeline.rotate.degrees"
                  size="small"
                  :disabled="processing"
                >
                  <el-radio-button :value="0">不旋转</el-radio-button>
                  <el-radio-button :value="90">90°</el-radio-button>
                  <el-radio-button :value="180">180°</el-radio-button>
                  <el-radio-button :value="270">270°</el-radio-button>
                </el-radio-group>

                <el-checkbox v-model="pipeline.rotate.flipH" :disabled="processing">
                  水平翻转
                </el-checkbox>
                <el-checkbox v-model="pipeline.rotate.flipV" :disabled="processing">
                  垂直翻转
                </el-checkbox>
              </div>
            </div>
          </el-collapse-item>

          <!-- 3. 滤镜 -->
          <el-collapse-item name="filter">
            <template #title>
              <div class="step-header" @click.stop>
                <el-switch
                  v-model="pipeline.filter.enabled"
                  :disabled="processing"
                  @change="(v) => handleStepToggle('filter', Boolean(v))"
                />
                <span class="step-name">3. 滤镜预设</span>
                <el-tag
                  size="small"
                  :type="pipeline.filter.enabled ? 'primary' : 'info'"
                  effect="plain"
                >
                  {{ pipeline.filter.enabled ? pipeline.filter.presetName : '未启用' }}
                </el-tag>
              </div>
            </template>

            <div class="step-body">
              <div class="control-row">
                <span class="control-label">选择预设</span>
                <el-select
                  v-model="pipeline.filter.presetName"
                  :disabled="processing"
                  class="preset-select"
                >
                  <el-option
                    v-for="preset in PRESETS"
                    :key="preset.name"
                    :label="preset.name"
                    :value="preset.name"
                  />
                </el-select>
              </div>
            </div>
          </el-collapse-item>

          <!-- 4. 水印 -->
          <el-collapse-item name="watermark">
            <template #title>
              <div class="step-header" @click.stop>
                <el-switch
                  v-model="pipeline.watermark.enabled"
                  :disabled="processing"
                  @change="(v) => handleStepToggle('watermark', Boolean(v))"
                />
                <span class="step-name">4. 文字水印</span>
                <el-tag
                  size="small"
                  :type="pipeline.watermark.enabled ? 'primary' : 'info'"
                  effect="plain"
                >
                  {{ pipeline.watermark.enabled ? '已启用' : '未启用' }}
                </el-tag>
              </div>
            </template>

            <div class="step-body">
              <div class="control-row">
                <span class="control-label">水印文字</span>
                <el-input
                  v-model="pipeline.watermark.text"
                  placeholder="请输入水印文字"
                  :disabled="processing"
                  class="watermark-text-input"
                />
                <span class="control-label">颜色</span>
                <el-color-picker
                  v-model="pipeline.watermark.color"
                  show-alpha
                  :disabled="processing"
                />
              </div>

              <div class="control-row">
                <div class="slider-inline">
                  <span class="control-label">透明度</span>
                  <el-slider
                    v-model="watermarkOpacityPct"
                    :min="5"
                    :max="100"
                    :disabled="processing"
                    class="inline-slider"
                  />
                  <span class="value-text">{{ watermarkOpacityPct }}%</span>
                </div>

                <div class="slider-inline">
                  <span class="control-label">字号（宽%）</span>
                  <el-slider
                    v-model="pipeline.watermark.sizePercent"
                    :min="1"
                    :max="20"
                    :disabled="processing"
                    class="inline-slider"
                  />
                  <span class="value-text">{{ pipeline.watermark.sizePercent }}%</span>
                </div>
              </div>

              <div class="control-row">
                <span class="control-label">排版方式</span>
                <el-radio-group
                  v-model="pipeline.watermark.mode"
                  size="small"
                  :disabled="processing"
                >
                  <el-radio-button value="single">九宫格定位</el-radio-button>
                  <el-radio-button value="tile">全图平铺</el-radio-button>
                </el-radio-group>
              </div>

              <div v-if="pipeline.watermark.mode === 'single'" class="position-row">
                <span class="control-label">位置</span>
                <div class="position-grid">
                  <el-button
                    v-for="cell in positionCells"
                    :key="cell.value"
                    size="small"
                    :type="pipeline.watermark.position === cell.value ? 'primary' : 'default'"
                    :disabled="processing"
                    @click="pipeline.watermark.position = cell.value"
                  >
                    {{ cell.label }}
                  </el-button>
                </div>
              </div>
            </div>
          </el-collapse-item>

          <!-- 5. 输出 -->
          <el-collapse-item name="output">
            <template #title>
              <div class="step-header">
                <span class="step-name">5. 输出设置</span>
                <el-tag size="small" type="success" effect="plain">始终生效</el-tag>
              </div>
            </template>

            <div class="step-body">
              <div class="control-row">
                <div class="control-item">
                  <span class="control-label">输出格式</span>
                  <el-select
                    v-model="pipeline.output.format"
                    :disabled="processing"
                    class="format-select"
                  >
                    <el-option
                      v-for="opt in outputFormatOptions"
                      :key="opt.value"
                      :label="opt.label"
                      :value="opt.value"
                    />
                  </el-select>
                </div>

                <template v-if="isLossyOutput">
                  <el-radio-group
                    v-model="pipeline.output.mode"
                    size="small"
                    :disabled="processing"
                  >
                    <el-radio-button value="quality">按画质</el-radio-button>
                    <el-radio-button value="target">按目标大小</el-radio-button>
                  </el-radio-group>

                  <div v-if="pipeline.output.mode === 'quality'" class="slider-inline">
                    <el-slider
                      v-model="outputQualityPct"
                      :min="1"
                      :max="100"
                      :disabled="processing"
                      class="inline-slider"
                    />
                    <span class="value-text">{{ outputQualityPct }}%</span>
                  </div>

                  <div v-else class="control-item">
                    <el-input-number
                      v-model="pipeline.output.targetKB"
                      :min="1"
                      :step="10"
                      :precision="0"
                      controls-position="right"
                      :disabled="processing"
                      class="num-input"
                    />
                    <span class="hint-text">KB</span>
                  </div>
                </template>
                <span v-else class="hint-text">PNG 将自动使用无损编码</span>
              </div>

              <div class="control-row">
                <span class="control-label">命名模板</span>
                <el-input
                  v-model="pipeline.output.filenameTemplate"
                  placeholder="{name}"
                  :disabled="processing"
                  class="template-input"
                />
                <span class="hint-text">
                  可用变量：{name} {index} {w} {h} {ext}
                </span>
              </div>

              <div v-if="firstFilenamePreview" class="preview-name-row">
                <span class="hint-text">首张输出文件名预览：</span>
                <el-tag size="small" type="info" effect="plain">
                  {{ firstFilenamePreview }}
                </el-tag>
              </div>
            </div>
          </el-collapse-item>
        </el-collapse>

        <div class="run-bar">
          <div class="run-actions">
            <el-button
              type="primary"
              :icon="VideoPlay"
              :loading="processing"
              @click="handleStartProcess"
            >
              开始处理（{{ items.length }} 张）
            </el-button>
            <el-button
              v-if="processing"
              type="danger"
              plain
              :icon="Close"
              :disabled="cancelRequested"
              @click="handleCancel"
            >
              {{ cancelRequested ? '正在停止…' : '取消' }}
            </el-button>
            <el-button
              :icon="FolderOpened"
              :loading="zipping"
              :disabled="doneItems.length === 0 || processing"
              @click="handleDownloadAll"
            >
              下载全部（ZIP）
            </el-button>
          </div>

          <div v-if="processing || processedCount > 0" class="progress-wrap">
            <el-progress
              :percentage="progressPercent"
              :status="
                !processing && processedCount === totalToProcess && totalToProcess > 0
                  ? 'success'
                  : undefined
              "
            />
            <span class="progress-text">
              {{ processedCount }} / {{ totalToProcess }}
            </span>
          </div>
        </div>
      </el-card>

      <el-card shadow="never" class="table-card">
        <el-table :data="items" row-key="id" class="batch-table">
          <el-table-column label="缩略图" width="74" align="center">
            <template #default="{ row }">
              <img
                v-if="row.thumbDataUrl"
                :src="row.thumbDataUrl"
                :alt="row.name"
                class="thumb-img checkerboard-bg"
              />
              <div v-else class="thumb-placeholder">…</div>
            </template>
          </el-table-column>

          <el-table-column prop="name" label="文件名" min-width="170" show-overflow-tooltip>
            <template #default="{ row }">
              <div class="name-cell">
                <span class="file-name">{{ row.name }}</span>
                <span v-if="row.outputName && row.outputName !== row.name" class="output-name">
                  → {{ row.outputName }}
                </span>
              </div>
            </template>
          </el-table-column>

          <el-table-column label="原大小" width="104" align="right">
            <template #default="{ row }">
              <span class="mono-num">{{ formatBytes(row.size) }}</span>
            </template>
          </el-table-column>

          <el-table-column label="尺寸" width="120" align="center">
            <template #default="{ row }">
              <span class="mono-num">
                {{ row.width && row.height ? `${row.width}×${row.height}` : '—' }}
              </span>
            </template>
          </el-table-column>

          <el-table-column label="状态" width="108" align="center">
            <template #default="{ row }">
              <el-tag v-if="row.status === 'pending'" type="info" size="small">待处理</el-tag>
              <el-tag v-else-if="row.status === 'processing'" type="warning" size="small">
                处理中…
              </el-tag>
              <el-tag v-else-if="row.status === 'done'" type="success" size="small">已完成</el-tag>
              <el-tag v-else-if="row.status === 'cancelled'" type="info" size="small">
                已取消
              </el-tag>
              <el-tooltip v-else :content="row.errorMsg || '处理失败'" placement="top">
                <el-tag type="danger" size="small">失败</el-tag>
              </el-tooltip>
            </template>
          </el-table-column>

          <el-table-column label="输出大小" width="108" align="right">
            <template #default="{ row }">
              <span class="mono-num">
                {{ row.outputSize !== null ? formatBytes(row.outputSize) : '—' }}
              </span>
            </template>
          </el-table-column>

          <el-table-column label="操作" width="136" align="center">
            <template #default="{ row }">
              <div class="row-actions">
                <el-button
                  size="small"
                  type="primary"
                  link
                  :icon="Download"
                  :disabled="!row.outputBlob"
                  @click="handleDownloadOne(row as BatchFileItem)"
                >
                  下载
                </el-button>
                <el-button
                  size="small"
                  type="danger"
                  link
                  :icon="Delete"
                  :disabled="processing"
                  @click="handleRemoveItem(row.id)"
                >
                  移除
                </el-button>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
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

.card-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.card-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.pipeline-collapse {
  border-top: none;
}

.step-header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.step-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.step-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 6px 4px 4px;
}

.control-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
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

.hint-text {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.num-input {
  width: 124px;
}

.preset-select {
  width: 160px;
}

.format-select {
  width: 130px;
}

.watermark-text-input {
  width: 240px;
}

.template-input {
  width: 240px;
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
  min-width: 40px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.position-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.position-grid {
  display: grid;
  grid-template-columns: repeat(3, 64px);
  gap: 6px;
}

.position-grid :deep(.el-button) {
  margin-left: 0;
}

.preview-name-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.run-bar {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.run-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.progress-wrap {
  display: flex;
  align-items: center;
  gap: 12px;
}

.progress-wrap :deep(.el-progress) {
  flex: 1;
}

.progress-text {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.thumb-img {
  width: 44px;
  height: 44px;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid var(--el-border-color-light);
  display: block;
  margin: 0 auto;
}

.thumb-placeholder {
  width: 44px;
  height: 44px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color-light);
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.name-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.file-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.output-name {
  font-size: 12px;
  color: var(--el-color-success);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mono-num {
  font-variant-numeric: tabular-nums;
}

.row-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
</style>
