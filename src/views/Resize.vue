<script setup lang="ts">
import { Link, RefreshLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { onUnmounted, ref, shallowRef, watch } from 'vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import ImagePreview from '@/components/ImagePreview.vue'
import { useImageLoader } from '@/composables/useImageLoader'
import { useIsMobile } from '@/composables/useIsMobile'
import { formatBytes } from '@/core/download'
import { sourceFormatOf } from '@/core/encode'
import { fitSize, resize } from '@/core/transform'
import type { OutputFormat } from '@/core/types'
import { getToolByPath } from '@/router'

const MAX_SIDE = 16384

const tool = getToolByPath('/resize')
const isMobile = useIsMobile()

const { canvas: sourceCanvas, info: fileInfo, loading, load, reset } = useImageLoader()
const resultCanvas = shallowRef<HTMLCanvasElement | null>(null)
const defaultFormat = ref<OutputFormat>('png')

const mode = ref<'pixel' | 'percent'>('pixel')
const targetWidth = ref(1)
const targetHeight = ref(1)
const keepRatio = ref(true)
const percent = ref(100)
const pixelated = ref(false)

let debounceTimer: number | null = null

function clearDebounce(): void {
  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

function clampDimensions(w: number, h: number, preserveRatio: boolean): { width: number; height: number } {
  let nextW = Math.max(1, Math.round(w))
  let nextH = Math.max(1, Math.round(h))

  if (nextW > MAX_SIDE || nextH > MAX_SIDE) {
    ElMessage.warning(`单边尺寸不能超过 ${MAX_SIDE} px，已自动限制`)
    if (preserveRatio) {
      const fitted = fitSize(nextW, nextH, {
        width: MAX_SIDE,
        height: MAX_SIDE,
        keepRatio: true,
      })
      nextW = Math.min(MAX_SIDE, fitted.width)
      nextH = Math.min(MAX_SIDE, fitted.height)
    } else {
      nextW = Math.min(MAX_SIDE, nextW)
      nextH = Math.min(MAX_SIDE, nextH)
    }
  }

  return { width: nextW, height: nextH }
}

function renderResult(): void {
  const src = sourceCanvas.value
  if (!src) {
    resultCanvas.value = null
    return
  }
  resultCanvas.value = resize(src, targetWidth.value, targetHeight.value, {
    smoothing: pixelated.value ? 'pixelated' : 'high',
  })
}

function scheduleRender(): void {
  clearDebounce()
  debounceTimer = window.setTimeout(() => {
    debounceTimer = null
    renderResult()
  }, 200)
}

function applyDimensions(w: number, h: number, preserveRatio: boolean): void {
  const clamped = clampDimensions(w, h, preserveRatio)
  targetWidth.value = clamped.width
  targetHeight.value = clamped.height
  if (fileInfo.value) {
    const pct = Math.round((clamped.width / fileInfo.value.width) * 100)
    percent.value = Math.min(400, Math.max(1, pct))
  }
}

function handleWidthChange(val: number | undefined): void {
  if (!fileInfo.value || val === undefined || !Number.isFinite(val)) return
  const next = fitSize(fileInfo.value.width, fileInfo.value.height, {
    width: val,
    keepRatio: keepRatio.value,
  })
  const finalH = keepRatio.value ? next.height : targetHeight.value
  applyDimensions(next.width, finalH, keepRatio.value)
}

function handleHeightChange(val: number | undefined): void {
  if (!fileInfo.value || val === undefined || !Number.isFinite(val)) return
  const next = fitSize(fileInfo.value.width, fileInfo.value.height, {
    height: val,
    keepRatio: keepRatio.value,
  })
  const finalW = keepRatio.value ? next.width : targetWidth.value
  applyDimensions(finalW, next.height, keepRatio.value)
}

function handlePercentChange(val: number | number[]): void {
  const raw = Array.isArray(val) ? (val[0] ?? 100) : val
  const clampedPct = Math.min(400, Math.max(1, Math.round(raw)))
  percent.value = clampedPct
  if (!fileInfo.value) return
  const next = fitSize(fileInfo.value.width, fileInfo.value.height, {
    percent: clampedPct,
    keepRatio: true,
  })
  const clamped = clampDimensions(next.width, next.height, true)
  targetWidth.value = clamped.width
  targetHeight.value = clamped.height
}

function toggleKeepRatio(): void {
  keepRatio.value = !keepRatio.value
  if (keepRatio.value && fileInfo.value) {
    const next = fitSize(fileInfo.value.width, fileInfo.value.height, {
      width: targetWidth.value,
      keepRatio: true,
    })
    applyDimensions(next.width, next.height, true)
  }
}

function applyPercentPreset(pct: number): void {
  mode.value = 'percent'
  handlePercentChange(pct)
}

function applyWidthPreset(width: number): void {
  if (!fileInfo.value) return
  mode.value = 'pixel'
  const next = fitSize(fileInfo.value.width, fileInfo.value.height, {
    width,
    keepRatio: true,
  })
  applyDimensions(next.width, next.height, true)
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  clearDebounce()
  const loaded = await load(file)
  if (!loaded) return
  const { info } = loaded
  defaultFormat.value = sourceFormatOf(info.type, info.name)
  mode.value = 'pixel'
  keepRatio.value = true
  percent.value = 100
  pixelated.value = false
  const clamped = clampDimensions(info.width, info.height, true)
  targetWidth.value = clamped.width
  targetHeight.value = clamped.height
  renderResult()
}

function handleReset(): void {
  clearDebounce()
  reset()
  resultCanvas.value = null
}

watch([targetWidth, targetHeight, pixelated], () => {
  if (!sourceCanvas.value) return
  scheduleRender()
})

onUnmounted(() => {
  clearDebounce()
  resultCanvas.value = null
})
</script>

<template>
  <div class="tool-page resize-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '缩放' }}</h1>
        <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
      </div>

      <el-button v-if="sourceCanvas" :icon="RefreshLeft" @click="handleReset">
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
          <el-descriptions-item label="尺寸变化" :span="isMobile ? 1 : 2">
            <span class="size-change">
              原 {{ fileInfo.width }}×{{ fileInfo.height }} → 新 {{ targetWidth }}×{{ targetHeight }}
            </span>
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <el-card shadow="never" class="controls-card">
        <div class="controls-stack">
          <div class="control-row">
            <span class="control-label">缩放方式</span>
            <el-radio-group v-model="mode">
              <el-radio-button value="pixel">按像素</el-radio-button>
              <el-radio-button value="percent">按百分比</el-radio-button>
            </el-radio-group>
          </div>

          <div v-if="mode === 'pixel'" class="control-row pixel-row">
            <div class="dim-input">
              <span class="control-label">宽度</span>
              <el-input-number
                :model-value="targetWidth"
                :min="1"
                :precision="0"
                controls-position="right"
                @change="handleWidthChange"
              />
              <span class="unit-text">px</span>
            </div>

            <el-tooltip :content="keepRatio ? '已锁定宽高比（点击解除）' : '已解除宽高比锁定（点击锁定）'" placement="top">
              <el-button
                :type="keepRatio ? 'primary' : 'default'"
                :plain="!keepRatio"
                :icon="Link"
                circle
                :title="keepRatio ? '解除宽高比锁定' : '锁定宽高比'"
                :aria-label="keepRatio ? '解除宽高比锁定' : '锁定宽高比'"
                @click="toggleKeepRatio"
              />
            </el-tooltip>

            <div class="dim-input">
              <span class="control-label">高度</span>
              <el-input-number
                :model-value="targetHeight"
                :min="1"
                :precision="0"
                controls-position="right"
                @change="handleHeightChange"
              />
              <span class="unit-text">px</span>
            </div>
          </div>

          <div v-else class="control-row percent-row">
            <span class="control-label">缩放比例</span>
            <el-slider
              :model-value="percent"
              :min="1"
              :max="400"
              class="percent-slider"
              @update:model-value="handlePercentChange"
            />
            <el-input-number
              :model-value="percent"
              :min="1"
              :max="400"
              :precision="0"
              controls-position="right"
              class="percent-input"
              @change="(v: number | undefined) => v !== undefined && handlePercentChange(v)"
            />
            <span class="unit-text">%</span>
          </div>

          <div class="control-row">
            <span class="control-label">快捷预设</span>
            <div class="preset-group">
              <el-button size="small" @click="applyPercentPreset(50)">50%</el-button>
              <el-button size="small" @click="applyWidthPreset(1920)">1920 宽</el-button>
              <el-button size="small" @click="applyWidthPreset(1280)">1280 宽</el-button>
              <el-button size="small" @click="applyWidthPreset(800)">800 宽</el-button>
            </div>
          </div>

          <div class="control-row">
            <el-checkbox v-model="pixelated">缩小时保留像素风格</el-checkbox>
          </div>
        </div>
      </el-card>

      <ImagePreview :canvas="resultCanvas" />

      <DownloadBar
        :canvas="resultCanvas"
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

.size-change {
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--el-color-primary);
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
  gap: 12px;
}

.control-label {
  font-size: 14px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}

.pixel-row {
  gap: 14px;
}

.dim-input {
  display: flex;
  align-items: center;
  gap: 8px;
}

.unit-text {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.percent-row {
  width: 100%;
}

.percent-slider {
  flex: 1;
  min-width: 180px;
  max-width: 420px;
}

.percent-input {
  width: 110px;
}

.preset-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

@media (max-width: 768px) {
  .percent-slider {
    min-width: 140px;
    max-width: 100%;
  }

  .dim-input {
    flex-wrap: wrap;
  }
}
</style>
