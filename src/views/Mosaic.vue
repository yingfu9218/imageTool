<script setup lang="ts">
import { Back, Check, Delete, RefreshLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { onUnmounted, ref, shallowRef } from 'vue'
import CanvasBrush from '@/components/CanvasBrush.vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import { useImageLoader } from '@/composables/useImageLoader'
import { useIsMobile } from '@/composables/useIsMobile'
import { formatBytes } from '@/core/download'
import { sourceFormatOf } from '@/core/encode'
import { blurRegion, pixelate } from '@/core/mosaic'
import type { OutputFormat } from '@/core/types'
import { getToolByPath } from '@/router'

const MAX_EDIT_HISTORY = 10

const tool = getToolByPath('/mosaic')
const isMobile = useIsMobile()

const { info: fileInfo, loading, load, reset } = useImageLoader()
const workingCanvas = shallowRef<HTMLCanvasElement | null>(null)
const defaultFormat = ref<OutputFormat>('png')

const brushRef = ref<InstanceType<typeof CanvasBrush> | null>(null)
const brushMode = ref<'brush' | 'rect'>('brush')
const brushSize = ref(40)
const eraseMode = ref(false)
const hasMask = ref(false)
const canUndoStroke = ref(false)

const effectType = ref<'mosaic' | 'blur'>('mosaic')
const blockSize = ref(16)
const blurRadius = ref(12)

const editHistory = shallowRef<HTMLCanvasElement[]>([])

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

function handleApply(): void {
  if (!workingCanvas.value || !brushRef.value) return
  if (!brushRef.value.hasMask()) {
    ElMessage.warning('请先涂抹需要打码的区域')
    return
  }

  try {
    const current = workingCanvas.value
    const mask = brushRef.value.getMask()
    const next =
      effectType.value === 'mosaic'
        ? pixelate(current, mask, blockSize.value)
        : blurRegion(current, mask, blurRadius.value)

    const nextHistory = [...editHistory.value, current]
    if (nextHistory.length > MAX_EDIT_HISTORY) {
      nextHistory.shift()
    }
    editHistory.value = nextHistory
    workingCanvas.value = next
    brushRef.value.clear()
    syncBrushState()
    ElMessage.success(effectType.value === 'mosaic' ? '已应用马赛克效果' : '已应用模糊效果')
  } catch (err) {
    const msg = err instanceof Error ? err.message : '打码处理失败'
    ElMessage.error(msg)
  }
}

function handleUndoApply(): void {
  if (editHistory.value.length === 0) return
  const nextHistory = [...editHistory.value]
  const prev = nextHistory.pop()
  if (!prev) return
  editHistory.value = nextHistory
  workingCanvas.value = prev
  brushRef.value?.clear()
  syncBrushState()
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  const loaded = await load(file)
  if (!loaded) return
  const { canvas, info } = loaded
  workingCanvas.value = canvas
  defaultFormat.value = sourceFormatOf(info.type, info.name)
  editHistory.value = []
  brushMode.value = 'brush'
  eraseMode.value = false
  brushSize.value = Math.min(200, Math.max(12, Math.round(Math.min(info.width, info.height) * 0.05)))
  hasMask.value = false
  canUndoStroke.value = false
}

function handleRechoose(): void {
  reset()
  workingCanvas.value = null
  editHistory.value = []
  hasMask.value = false
  canUndoStroke.value = false
}

onUnmounted(() => {
  workingCanvas.value = null
  editHistory.value = []
})
</script>

<template>
  <div class="tool-page mosaic-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '马赛克打码' }}</h1>
        <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
      </div>

      <el-button v-if="workingCanvas" :icon="RefreshLeft" @click="handleRechoose">
        重新选择图片
      </el-button>
    </div>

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
            <el-radio-group v-model="brushMode" size="small">
              <el-radio-button value="brush">画笔</el-radio-button>
              <el-radio-button value="rect">矩形</el-radio-button>
            </el-radio-group>

            <el-checkbox v-model="eraseMode" border size="small">橡皮擦</el-checkbox>

            <div class="slider-inline">
              <span class="control-label">画笔大小</span>
              <el-slider
                v-model="brushSize"
                :min="5"
                :max="200"
                :disabled="brushMode !== 'brush'"
                class="brush-slider"
              />
              <span class="value-text">{{ brushSize }} px</span>
            </div>

            <div class="tool-actions">
              <el-button
                size="small"
                :icon="Back"
                :disabled="!canUndoStroke"
                @click="handleBrushUndo"
              >
                撤销
              </el-button>
              <el-button
                size="small"
                :icon="Delete"
                :disabled="!hasMask"
                @click="handleBrushClear"
              >
                清除涂抹
              </el-button>
            </div>
          </div>

          <div class="control-row">
            <span class="control-label">打码效果</span>
            <el-radio-group v-model="effectType" size="small">
              <el-radio-button value="mosaic">马赛克</el-radio-button>
              <el-radio-button value="blur">模糊</el-radio-button>
            </el-radio-group>

            <div v-if="effectType === 'mosaic'" class="slider-inline">
              <span class="control-label">块大小</span>
              <el-slider v-model="blockSize" :min="4" :max="60" class="effect-slider" />
              <span class="value-text">{{ blockSize }} px</span>
            </div>

            <div v-else class="slider-inline">
              <span class="control-label">模糊半径</span>
              <el-slider v-model="blurRadius" :min="2" :max="40" class="effect-slider" />
              <span class="value-text">{{ blurRadius }} px</span>
            </div>

            <div class="apply-actions">
              <el-button
                :icon="RefreshLeft"
                :disabled="editHistory.length === 0"
                @click="handleUndoApply"
              >
                撤销打码（{{ editHistory.length }}）
              </el-button>
              <el-button
                type="primary"
                :icon="Check"
                :disabled="!hasMask"
                @click="handleApply"
              >
                应用
              </el-button>
            </div>
          </div>
        </div>
      </el-card>

      <CanvasBrush
        ref="brushRef"
        :source="workingCanvas"
        :brush-size="brushSize"
        :mode="brushMode"
        :erase="eraseMode"
        @change="syncBrushState"
      />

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

.effect-slider {
  width: 150px;
}

.value-text {
  min-width: 46px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.tool-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.apply-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-left: auto;
}

@media (max-width: 768px) {
  .slider-inline {
    width: 100%;
    flex-wrap: wrap;
  }

  .brush-slider,
  .effect-slider {
    flex: 1;
    width: auto;
    min-width: 120px;
  }

  .tool-actions,
  .apply-actions {
    margin-left: 0;
    flex-wrap: wrap;
    width: 100%;
  }
}
</style>
