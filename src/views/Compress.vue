<script setup lang="ts">
import { Download, FolderOpened, Plus, RefreshLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, markRaw, onUnmounted, reactive, ref } from 'vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import ImagePreview from '@/components/ImagePreview.vue'
import { compressToTarget } from '@/core/compress'
import { downloadBlob, formatBytes, replaceExt } from '@/core/download'
import { encodeCanvas, extOf, sourceFormatOf } from '@/core/encode'
import { getImageInfo, loadImage } from '@/core/load'
import { makeThumbnail } from '@/core/thumbnail'
import { fitSize, resize } from '@/core/transform'
import type { ImageInfo, OutputFormat } from '@/core/types'
import { getToolByPath } from '@/router'

type CompressStatus = 'pending' | 'processing' | 'done' | 'error'

interface CompressItem {
  id: number
  file: File
  name: string
  originalSize: number
  thumbUrl: string
  status: CompressStatus
  errorMsg: string
  outputBlob: Blob | null
  outputSize: number | null
  outputFormat: OutputFormat | null
  usedQuality: number | null
  reachedTarget: boolean
  info: ImageInfo | null
  sourceCanvas: HTMLCanvasElement | null
  compressedCanvas: HTMLCanvasElement | null
}

const formatOptions: { label: string; value: OutputFormat }[] = [
  { label: 'JPG', value: 'jpeg' },
  { label: 'WebP', value: 'webp' },
  { label: 'AVIF', value: 'avif' },
  { label: 'PNG', value: 'png' },
]

const tool = getToolByPath('/compress')

const items = ref<CompressItem[]>([])
const outputFormat = ref<OutputFormat>('jpeg')
const compressMode = ref<'quality' | 'target'>('quality')
const quality = ref(80)
const targetKB = ref(200)
const maxWidth = ref(0)
const compressing = ref(false)
const zipping = ref(false)
const selectedId = ref<number | null>(null)
const loadingPreview = ref(false)
const addMoreInputRef = ref<HTMLInputElement | null>(null)

let nextItemId = 1
let activeRunId = 0
let isUnmounted = false

const isPngMode = computed(() => outputFormat.value === 'png')
const doneItems = computed(() =>
  items.value.filter((item) => item.status === 'done' && item.outputBlob !== null),
)
const selectedItem = computed(
  () => items.value.find((item) => item.id === selectedId.value) ?? null,
)

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0)
  })
}

function releaseItemCanvases(): void {
  for (const item of items.value) {
    item.sourceCanvas = null
    item.compressedCanvas = null
  }
}

async function generateThumbnailsFor(newItems: CompressItem[]): Promise<void> {
  for (const item of newItems) {
    if (isUnmounted) return
    if (!items.value.some((existing) => existing.id === item.id)) continue
    try {
      const thumb = await makeThumbnail(item.sourceCanvas ?? item.file, 96)
      if (isUnmounted) return
      if (items.value.some((existing) => existing.id === item.id)) {
        item.thumbUrl = thumb
      }
    } catch {
      // Keep placeholder thumbnail; decode error will surface during compression
    }
    await yieldToUi()
  }
}

function appendFiles(files: File[]): void {
  if (files.length === 0) return
  if (items.value.length === 0) {
    const first = files[0]
    if (first) {
      outputFormat.value = sourceFormatOf(first.type, first.name)
    }
  }
  const additions: CompressItem[] = files.map((file) =>
    reactive<CompressItem>({
      id: nextItemId++,
      file: markRaw(file),
      name: file.name,
      originalSize: file.size,
      thumbUrl: '',
      status: 'pending',
      errorMsg: '',
      outputBlob: null,
      outputSize: null,
      outputFormat: null,
      usedQuality: null,
      reachedTarget: true,
      info: null,
      sourceCanvas: null,
      compressedCanvas: null,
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

function handleReset(): void {
  activeRunId++
  compressing.value = false
  releaseItemCanvases()
  items.value = []
  selectedId.value = null
}

function handleQualityChange(val: number | number[]): void {
  quality.value = Array.isArray(val) ? (val[0] ?? 80) : val
}

function ratioText(item: CompressItem): string {
  if (item.outputSize === null || item.originalSize <= 0) return '—'
  const pct = ((item.outputSize - item.originalSize) / item.originalSize) * 100
  if (pct < 0) return `${pct.toFixed(1)}%`
  if (pct > 0) return `+${pct.toFixed(1)}%`
  return '0.0%'
}

function ratioClass(item: CompressItem): string {
  if (item.outputSize === null || item.originalSize <= 0) return ''
  if (item.outputSize < item.originalSize) return 'ratio-smaller'
  if (item.outputSize > item.originalSize) return 'ratio-larger'
  return ''
}

async function ensurePreviewCanvases(item: CompressItem): Promise<void> {
  loadingPreview.value = true
  try {
    if (!item.sourceCanvas) {
      const src = await loadImage(item.file)
      item.sourceCanvas = markRaw(src)
      item.info = getImageInfo(item.file, src)
    }
    if (item.outputBlob && !item.compressedCanvas) {
      const decoded = await loadImage(item.outputBlob)
      item.compressedCanvas = markRaw(decoded)
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '加载对比预览失败'
    ElMessage.error(msg)
  } finally {
    loadingPreview.value = false
  }
}

async function handleRowClick(row: CompressItem): Promise<void> {
  selectedId.value = row.id
  await ensurePreviewCanvases(row)
}

async function handleStartCompress(): Promise<void> {
  if (compressing.value || items.value.length === 0) return
  compressing.value = true
  const runId = ++activeRunId
  const format = outputFormat.value
  const mode = compressMode.value
  const q01 = quality.value / 100
  const targetBytes = Math.max(1, targetKB.value) * 1024
  const widthLimit = Math.max(0, Math.round(maxWidth.value))

  try {
    for (const item of items.value) {
      if (runId !== activeRunId) break
      item.status = 'processing'
      item.errorMsg = ''
      item.outputBlob = null
      item.outputSize = null
      item.outputFormat = null
      item.usedQuality = null
      item.reachedTarget = true
      item.compressedCanvas = null
      await yieldToUi()

      try {
        let srcCanvas = item.sourceCanvas
        if (!srcCanvas) {
          srcCanvas = markRaw(await loadImage(item.file))
          item.sourceCanvas = srcCanvas
        }
        if (!item.info) {
          item.info = getImageInfo(item.file, srcCanvas)
        }

        let workCanvas: HTMLCanvasElement = srcCanvas
        if (widthLimit > 0 && srcCanvas.width > widthLimit) {
          const fitted = fitSize(srcCanvas.width, srcCanvas.height, {
            width: widthLimit,
            keepRatio: true,
          })
          workCanvas = resize(srcCanvas, fitted.width, fitted.height)
        }

        let blob: Blob
        if (format === 'png') {
          blob = await encodeCanvas(workCanvas, { format: 'png' })
          item.usedQuality = null
          item.reachedTarget = true
        } else if (mode === 'quality') {
          blob = await encodeCanvas(workCanvas, { format, quality: q01 })
          item.usedQuality = q01
          item.reachedTarget = true
        } else {
          const res = await compressToTarget(workCanvas, format, targetBytes)
          blob = res.blob
          item.usedQuality = res.quality
          item.reachedTarget = res.reachedTarget
        }

        if (runId !== activeRunId) break
        item.outputBlob = markRaw(blob)
        item.outputSize = blob.size
        item.outputFormat = format
        item.status = 'done'

        if (selectedId.value === item.id) {
          await ensurePreviewCanvases(item)
        }
      } catch (err) {
        if (runId !== activeRunId) break
        item.status = 'error'
        item.errorMsg = err instanceof Error ? err.message : '压缩失败'
      }

      await yieldToUi()
    }
  } finally {
    if (runId === activeRunId) {
      compressing.value = false
    }
  }
}

function outputFilenameFor(item: CompressItem): string {
  const fmt = item.outputFormat ?? outputFormat.value
  return replaceExt(item.name || 'image', extOf(fmt))
}

function handleDownloadOne(item: CompressItem): void {
  if (!item.outputBlob) return
  const filename = outputFilenameFor(item)
  downloadBlob(item.outputBlob, filename)
}

function deduplicateZipName(baseName: string, usedNames: Set<string>): string {
  if (!usedNames.has(baseName)) {
    usedNames.add(baseName)
    return baseName
  }
  const dotIdx = baseName.lastIndexOf('.')
  const stem = dotIdx > 0 ? baseName.slice(0, dotIdx) : baseName
  const ext = dotIdx > 0 ? baseName.slice(dotIdx) : ''
  let index = 1
  while (usedNames.has(`${stem} (${index})${ext}`)) {
    index++
  }
  const unique = `${stem} (${index})${ext}`
  usedNames.add(unique)
  return unique
}

async function handleDownloadAll(): Promise<void> {
  if (zipping.value || doneItems.value.length === 0) return
  zipping.value = true
  try {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    const usedNames = new Set<string>()

    for (const item of doneItems.value) {
      if (!item.outputBlob) continue
      const name = deduplicateZipName(outputFilenameFor(item), usedNames)
      zip.file(name, item.outputBlob)
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' })
    downloadBlob(zipBlob, 'compressed.zip')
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
  releaseItemCanvases()
  items.value = []
})
</script>

<template>
  <div class="tool-page compress-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '压缩' }}</h1>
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
        <el-button :icon="Plus" :disabled="compressing" @click="triggerAddMore">
          添加图片
        </el-button>
        <el-button :icon="RefreshLeft" @click="handleReset">重新选择图片</el-button>
      </div>
    </div>

    <ImageDropzone v-if="items.length === 0" multiple @files="handleDropzoneFiles" />

    <template v-if="items.length > 0">
      <el-card shadow="never" class="controls-card">
        <div class="controls-stack">
          <div class="control-row">
            <div class="control-item">
              <span class="control-label">输出格式</span>
              <el-select v-model="outputFormat" class="format-select" :disabled="compressing">
                <el-option
                  v-for="opt in formatOptions"
                  :key="opt.value"
                  :label="opt.label"
                  :value="opt.value"
                />
              </el-select>
            </div>

            <div class="control-item">
              <span class="control-label">最大宽度</span>
              <el-input-number
                v-model="maxWidth"
                :min="0"
                :max="16384"
                :step="100"
                :precision="0"
                controls-position="right"
                :disabled="compressing"
                class="width-input"
              />
              <span class="hint-text">px（0 = 不限）</span>
            </div>
          </div>

          <div v-if="!isPngMode" class="control-row">
            <span class="control-label">压缩模式</span>
            <el-radio-group v-model="compressMode" :disabled="compressing">
              <el-radio-button value="quality">按质量</el-radio-button>
              <el-radio-button value="target">按目标大小</el-radio-button>
            </el-radio-group>

            <div v-if="compressMode === 'quality'" class="quality-control">
              <el-slider
                :model-value="quality"
                :min="1"
                :max="100"
                :disabled="compressing"
                class="quality-slider"
                @update:model-value="handleQualityChange"
              />
              <span class="quality-value">{{ quality }}%</span>
            </div>

            <div v-else class="target-control">
              <el-input-number
                v-model="targetKB"
                :min="1"
                :step="10"
                :precision="0"
                controls-position="right"
                :disabled="compressing"
                class="kb-input"
              />
              <span class="hint-text">KB</span>
            </div>
          </div>

          <div v-else class="png-hint">
            PNG 模式使用无损 oxipng 压缩优化，保持原画质不变。
          </div>

          <div class="action-row">
            <el-button type="primary" :loading="compressing" @click="handleStartCompress">
              开始压缩
            </el-button>
            <el-button
              :icon="FolderOpened"
              :loading="zipping"
              :disabled="doneItems.length === 0 || compressing"
              @click="handleDownloadAll"
            >
              全部下载（ZIP）
            </el-button>
          </div>
        </div>
      </el-card>

      <el-card shadow="never" class="table-card">
        <div class="table-tip">点击任意行可查看压缩前后对比预览</div>
        <el-table
          :data="items"
          row-key="id"
          highlight-current-row
          class="compress-table"
          @row-click="handleRowClick"
        >
          <el-table-column label="缩略图" width="76" align="center">
            <template #default="{ row }">
              <img
                v-if="row.thumbUrl"
                :src="row.thumbUrl"
                :alt="row.name"
                class="thumb-img checkerboard-bg"
              />
              <div v-else class="thumb-placeholder">…</div>
            </template>
          </el-table-column>

          <el-table-column prop="name" label="文件名" min-width="180" show-overflow-tooltip />

          <el-table-column label="原大小" width="110" align="right">
            <template #default="{ row }">
              <span class="mono-num">{{ formatBytes(row.originalSize) }}</span>
            </template>
          </el-table-column>

          <el-table-column label="压缩后" width="110" align="right">
            <template #default="{ row }">
              <span class="mono-num">
                {{ row.outputSize !== null ? formatBytes(row.outputSize) : '—' }}
              </span>
            </template>
          </el-table-column>

          <el-table-column label="压缩率" width="100" align="right">
            <template #default="{ row }">
              <span class="mono-num" :class="ratioClass(row as CompressItem)">
                {{ ratioText(row as CompressItem) }}
              </span>
            </template>
          </el-table-column>

          <el-table-column label="状态" width="140" align="center">
            <template #default="{ row }">
              <el-tag v-if="row.status === 'pending'" type="info" size="small">待压缩</el-tag>
              <el-tag v-else-if="row.status === 'processing'" type="warning" size="small">
                压缩中…
              </el-tag>
              <template v-else-if="row.status === 'done'">
                <el-tag type="success" size="small">已完成</el-tag>
                <el-tooltip
                  v-if="!row.reachedTarget"
                  content="最低画质仍大于目标大小，已输出最小结果"
                  placement="top"
                >
                  <el-tag type="warning" size="small" class="sub-tag">未达目标</el-tag>
                </el-tooltip>
              </template>
              <el-tooltip v-else :content="row.errorMsg || '压缩失败'" placement="top">
                <el-tag type="danger" size="small">失败</el-tag>
              </el-tooltip>
            </template>
          </el-table-column>

          <el-table-column label="单张下载" width="108" align="center">
            <template #default="{ row }">
              <el-button
                size="small"
                type="primary"
                link
                :icon="Download"
                :disabled="!row.outputBlob"
                @click.stop="handleDownloadOne(row as CompressItem)"
              >
                下载
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>

      <el-card v-if="selectedItem" shadow="never" class="compare-card">
        <div class="compare-header">
          <span class="compare-title">对比预览：{{ selectedItem.name }}</span>
          <div class="compare-meta">
            <el-tag v-if="selectedItem.info" size="small" type="info" effect="plain">
              原图 {{ selectedItem.info.width }}×{{ selectedItem.info.height }} ·
              {{ formatBytes(selectedItem.info.size) }}
            </el-tag>
            <el-tag v-if="selectedItem.outputSize !== null" size="small" type="success" effect="plain">
              压缩后 {{ formatBytes(selectedItem.outputSize) }}
              <template v-if="selectedItem.usedQuality !== null">
                （质量 {{ Math.round(selectedItem.usedQuality * 100) }}%）
              </template>
            </el-tag>
          </div>
        </div>

        <div v-if="loadingPreview" class="loading-text">正在生成对比预览…</div>
        <ImagePreview
          v-else-if="selectedItem.compressedCanvas && selectedItem.sourceCanvas"
          :canvas="selectedItem.compressedCanvas"
          :compare="selectedItem.sourceCanvas"
        />
        <ImagePreview v-else-if="selectedItem.sourceCanvas" :canvas="selectedItem.sourceCanvas" />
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

.controls-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.control-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
}

.control-item {
  display: flex;
  align-items: center;
  gap: 10px;
}

.control-label {
  font-size: 14px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}

.format-select {
  width: 112px;
}

.width-input {
  width: 130px;
}

.kb-input {
  width: 130px;
}

.quality-control {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 200px;
  max-width: 340px;
}

.quality-slider {
  flex: 1;
}

.quality-value {
  min-width: 40px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.target-control {
  display: flex;
  align-items: center;
  gap: 8px;
}

.hint-text {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.png-hint {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.action-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.table-tip {
  margin-bottom: 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.compress-table :deep(.el-table__row) {
  cursor: pointer;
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

.mono-num {
  font-variant-numeric: tabular-nums;
}

.ratio-smaller {
  color: var(--el-color-success);
  font-weight: 500;
}

.ratio-larger {
  color: var(--el-color-danger);
  font-weight: 500;
}

.sub-tag {
  margin-left: 4px;
}

.compare-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}

.compare-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  word-break: break-all;
}

.compare-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.loading-text {
  padding: 28px 0;
  text-align: center;
  color: var(--el-text-color-secondary);
}

@media (max-width: 768px) {
  .control-item {
    flex-wrap: wrap;
  }

  .quality-control {
    min-width: 0;
    width: 100%;
    max-width: 100%;
    flex-wrap: wrap;
  }

  .quality-slider {
    min-width: 120px;
  }
}
</style>
