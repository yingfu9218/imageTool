<script setup lang="ts">
import { Back, Delete, MagicStick, RefreshLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { onUnmounted, ref, shallowRef } from 'vue'
import CanvasBrush from '@/components/CanvasBrush.vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import ImagePreview from '@/components/ImagePreview.vue'
import { useImageLoader } from '@/composables/useImageLoader'
import { useIsMobile } from '@/composables/useIsMobile'
import { formatBytes } from '@/core/download'
import { sourceFormatOf } from '@/core/encode'
import { inpaint, isOpenCvLoaded, loadOpenCv, type InpaintMethod } from '@/core/inpaint'
import type { OutputFormat } from '@/core/types'
import { getToolByPath } from '@/router'

const MAX_REPAIR_HISTORY = 10

const tool = getToolByPath('/remove-watermark')
const isMobile = useIsMobile()

const { canvas: originalCanvas, info: fileInfo, loading, load, reset } = useImageLoader()
const workingCanvas = shallowRef<HTMLCanvasElement | null>(null)
const defaultFormat = ref<OutputFormat>('png')

const brushRef = ref<InstanceType<typeof CanvasBrush> | null>(null)
const brushMode = ref<'brush' | 'rect'>('brush')
const brushSize = ref(36)
const eraseMode = ref(false)
const hasMask = ref(false)
const canUndoStroke = ref(false)

const radius = ref(5)
const method = ref<InpaintMethod>('telea')

const repairing = ref(false)
const repairStatusText = ref('')
const repairHistory = shallowRef<HTMLCanvasElement[]>([])

let isUnmounted = false

function syncBrushState(): void {
  hasMask.value = brushRef.value?.hasMask() ?? false
  canUndoStroke.value = brushRef.value?.canUndo() ?? false
}

function handleBrushUndo(): void {
  brushRef.value?.undo()
  syncBrushState()
}

function handleBrushClear(): void {
  brushRef.value?.clear()
  syncBrushState()
}

function waitForPaint(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.setTimeout(resolve, 16)
    })
  })
}

async function handleRepair(): Promise<void> {
  if (!workingCanvas.value || !brushRef.value || repairing.value) return
  if (!brushRef.value.hasMask()) {
    ElMessage.warning('请先涂抹需要去除的区域')
    return
  }

  repairing.value = true
  try {
    if (!isOpenCvLoaded()) {
      repairStatusText.value = '首次使用需加载 OpenCV（约 4MB），请稍候…'
      await waitForPaint()
      await loadOpenCv()
      if (isUnmounted) return
    }

    repairStatusText.value = '正在修复选中区域，请稍候…'
    await waitForPaint()

    const mask = brushRef.value.getMask()
    const current = workingCanvas.value
    const repaired = await inpaint(current, mask, {
      radius: radius.value,
      method: method.value,
    })
    if (isUnmounted) return

    const nextHistory = [...repairHistory.value, current]
    if (nextHistory.length > MAX_REPAIR_HISTORY) {
      nextHistory.shift()
    }
    repairHistory.value = nextHistory
    workingCanvas.value = repaired
    brushRef.value.clear()
    syncBrushState()
    ElMessage.success('修复完成，可继续涂抹或下载结果')
  } catch (err) {
    if (isUnmounted) return
    const msg = err instanceof Error ? err.message : '修复失败，请重试'
    ElMessage.error(msg)
  } finally {
    if (!isUnmounted) {
      repairing.value = false
      repairStatusText.value = ''
    }
  }
}

function handleUndoRepair(): void {
  if (repairHistory.value.length === 0 || repairing.value) return
  const nextHistory = [...repairHistory.value]
  const prev = nextHistory.pop()
  if (!prev) return
  repairHistory.value = nextHistory
  workingCanvas.value = prev
  brushRef.value?.clear()
  syncBrushState()
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  const loaded = await load(file)
  if (!loaded || isUnmounted) return
  const { canvas, info } = loaded
  workingCanvas.value = canvas
  defaultFormat.value = sourceFormatOf(info.type, info.name)
  repairHistory.value = []
  brushMode.value = 'brush'
  eraseMode.value = false
  brushSize.value = Math.min(200, Math.max(12, Math.round(Math.min(info.width, info.height) * 0.04)))
  hasMask.value = false
  canUndoStroke.value = false
}

function handleRechoose(): void {
  if (repairing.value) return
  reset()
  workingCanvas.value = null
  repairHistory.value = []
  hasMask.value = false
  canUndoStroke.value = false
}

onUnmounted(() => {
  isUnmounted = true
  workingCanvas.value = null
  repairHistory.value = []
})
</script>

<template>
  <div class="tool-page remove-watermark-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '去水印' }}</h1>
        <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
      </div>

      <el-button
        v-if="workingCanvas"
        :icon="RefreshLeft"
        :disabled="repairing"
        @click="handleRechoose"
      >
        重新选择图片
      </el-button>
    </div>

    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="适合去除纯色或简单纹理背景上的文字、logo、小瑕疵；复杂背景效果有限。请仅处理你拥有版权或授权的图片。"
    />

    <ImageDropzone v-if="!workingCanvas && !loading" @files="handleFiles" />

    <el-card v-if="loading" shadow="never" class="loading-card">
      <div class="loading-text">正在本地解码图片，请稍候…</div>
    </el-card>

    <template v-if="workingCanvas && fileInfo && !loading">
      <el-card shadow="never" class="info-card">
        <el-descriptions :column="isMobile ? 1 : 3" size="small" border>
          <el-descriptions-item label="文件名">
            <span class="file-name">{{ fileInfo.name }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="原始大小">
            {{ formatBytes(fileInfo.size) }}
          </el-descriptions-item>
          <el-descriptions-item label="图片尺寸">
            {{ fileInfo.width }} × {{ fileInfo.height }} px
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <el-card shadow="never" class="controls-card">
        <div class="controls-stack">
          <div class="control-row">
            <span class="control-label">涂抹工具</span>
            <el-radio-group v-model="brushMode" size="small" :disabled="repairing">
              <el-radio-button value="brush">画笔</el-radio-button>
              <el-radio-button value="rect">矩形</el-radio-button>
            </el-radio-group>

            <el-checkbox v-model="eraseMode" border size="small" :disabled="repairing">
              橡皮擦
            </el-checkbox>

            <div class="slider-inline">
              <span class="control-label">画笔大小</span>
              <el-slider
                v-model="brushSize"
                :min="5"
                :max="200"
                :disabled="repairing || brushMode !== 'brush'"
                class="brush-slider"
              />
              <span class="value-text">{{ brushSize }} px</span>
            </div>

            <div class="tool-actions">
              <el-button
                size="small"
                :icon="Back"
                :disabled="!canUndoStroke || repairing"
                @click="handleBrushUndo"
              >
                撤销
              </el-button>
              <el-button
                size="small"
                :icon="Delete"
                :disabled="!hasMask || repairing"
                @click="handleBrushClear"
              >
                清除涂抹
              </el-button>
            </div>
          </div>

          <div class="control-row">
            <div class="slider-inline">
              <span class="control-label">修复半径</span>
              <el-slider
                v-model="radius"
                :min="1"
                :max="20"
                :disabled="repairing"
                class="radius-slider"
              />
              <span class="value-text">{{ radius }} px</span>
            </div>

            <div class="method-inline">
              <span class="control-label">算法</span>
              <el-radio-group v-model="method" size="small" :disabled="repairing">
                <el-radio-button value="telea">TELEA 快速</el-radio-button>
                <el-radio-button value="ns">NS 平滑</el-radio-button>
              </el-radio-group>
            </div>

            <div class="repair-actions">
              <el-button
                :icon="RefreshLeft"
                :disabled="repairHistory.length === 0 || repairing"
                @click="handleUndoRepair"
              >
                撤销修复（{{ repairHistory.length }}）
              </el-button>
              <el-button
                type="primary"
                :icon="MagicStick"
                :loading="repairing"
                :disabled="!hasMask"
                @click="handleRepair"
              >
                开始修复
              </el-button>
            </div>
          </div>
        </div>
      </el-card>

      <div class="editor-wrapper" v-loading="repairing" :element-loading-text="repairStatusText">
        <CanvasBrush
          ref="brushRef"
          :source="workingCanvas"
          :brush-size="brushSize"
          :mode="brushMode"
          :erase="eraseMode"
          @change="syncBrushState"
        />
      </div>

      <template v-if="repairHistory.length > 0 && originalCanvas">
        <div class="section-header">修复前后对比（拖动中间滑块对比）</div>
        <ImagePreview :canvas="workingCanvas" :compare="originalCanvas" />
      </template>

      <DownloadBar
        :canvas="workingCanvas"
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
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}

.slider-inline {
  display: flex;
  align-items: center;
  gap: 10px;
}

.brush-slider {
  width: 140px;
}

.radius-slider {
  width: 120px;
}

.value-text {
  min-width: 46px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.method-inline {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tool-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.repair-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}

.editor-wrapper {
  position: relative;
  border-radius: 10px;
  overflow: hidden;
}

.section-header {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

@media (max-width: 768px) {
  .slider-inline {
    width: 100%;
    flex-wrap: wrap;
  }

  .brush-slider,
  .radius-slider {
    flex: 1;
    width: auto;
    min-width: 120px;
  }

  .tool-actions,
  .repair-actions {
    margin-left: 0;
    flex-wrap: wrap;
    width: 100%;
  }
}
</style>
