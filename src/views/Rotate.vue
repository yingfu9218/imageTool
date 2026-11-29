<script setup lang="ts">
import { RefreshLeft, RefreshRight, Sort, Switch } from '@element-plus/icons-vue'
import { computed, ref } from 'vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import ImagePreview from '@/components/ImagePreview.vue'
import { useImageLoader } from '@/composables/useImageLoader'
import { useIsMobile } from '@/composables/useIsMobile'
import { formatBytes } from '@/core/download'
import { sourceFormatOf } from '@/core/encode'
import { flip, rotate } from '@/core/transform'
import type { OutputFormat } from '@/core/types'
import { getToolByPath } from '@/router'

const tool = getToolByPath('/rotate')
const isMobile = useIsMobile()

const { canvas: sourceCanvas, info: fileInfo, loading, load, reset } = useImageLoader()
const defaultFormat = ref<OutputFormat>('png')
const jpegBg = ref<string | null>('#ffffff')

const angle = ref(0)
const flipH = ref(false)
const flipV = ref(false)

const effectiveBg = computed(() => jpegBg.value || '#ffffff')

const resultCanvas = computed<HTMLCanvasElement | null>(() => {
  const src = sourceCanvas.value
  if (!src) return null
  const flipped = flipH.value || flipV.value ? flip(src, flipH.value, flipV.value) : src
  return rotate(flipped, angle.value)
})

function normalizeAngle(deg: number): number {
  let a = Math.round(deg)
  while (a > 180) a -= 360
  while (a < -180) a += 360
  return a
}

function rotateLeft90(): void {
  angle.value = normalizeAngle(angle.value - 90)
}

function rotateRight90(): void {
  angle.value = normalizeAngle(angle.value + 90)
}

function toggleFlipH(): void {
  flipH.value = !flipH.value
}

function toggleFlipV(): void {
  flipV.value = !flipV.value
}

function resetTransform(): void {
  angle.value = 0
  flipH.value = false
  flipV.value = false
}

function handleAngleSlider(val: number | number[]): void {
  angle.value = Array.isArray(val) ? (val[0] ?? 0) : val
}

function handleAngleInput(val: number | undefined): void {
  if (val === undefined || !Number.isFinite(val)) return
  angle.value = Math.min(180, Math.max(-180, Math.round(val)))
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  const loaded = await load(file)
  if (!loaded) return
  defaultFormat.value = sourceFormatOf(loaded.info.type, loaded.info.name)
  resetTransform()
}

function handleRechoose(): void {
  reset()
  resetTransform()
}
</script>

<template>
  <div class="tool-page rotate-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '旋转翻转' }}</h1>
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
          <el-descriptions-item label="当前尺寸">
            {{ resultCanvas?.width ?? fileInfo.width }} × {{ resultCanvas?.height ?? fileInfo.height }} px
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <el-card shadow="never" class="controls-card">
        <div class="controls-stack">
          <div class="button-row">
            <el-button :icon="RefreshLeft" @click="rotateLeft90">左转 90°</el-button>
            <el-button :icon="RefreshRight" @click="rotateRight90">右转 90°</el-button>
            <el-button :type="flipH ? 'primary' : 'default'" :icon="Switch" @click="toggleFlipH">
              水平翻转
            </el-button>
            <el-button :type="flipV ? 'primary' : 'default'" :icon="Sort" @click="toggleFlipV">
              垂直翻转
            </el-button>
            <el-button @click="resetTransform">重置</el-button>
          </div>

          <div class="angle-row">
            <span class="control-label">旋转角度</span>
            <el-slider
              :model-value="angle"
              :min="-180"
              :max="180"
              :step="1"
              class="angle-slider"
              @update:model-value="handleAngleSlider"
            />
            <el-input-number
              :model-value="angle"
              :min="-180"
              :max="180"
              :step="1"
              :precision="0"
              controls-position="right"
              class="angle-input"
              @change="handleAngleInput"
            />
            <span class="unit-text">°</span>
          </div>

          <p class="angle-note">
            非 90° 倍数旋转会扩展画布，空白区域为透明（JPG 导出时以背景色填充）
          </p>
        </div>
      </el-card>

      <ImagePreview :canvas="resultCanvas" />

      <DownloadBar
        :canvas="resultCanvas"
        :filename="fileInfo.name"
        :default-format="defaultFormat"
        :background="effectiveBg"
      >
        <template #extra="{ format }">
          <div v-if="format === 'jpeg'" class="bg-picker-item">
            <span class="bg-picker-label">背景填充色</span>
            <el-color-picker v-model="jpegBg" />
          </div>
        </template>
      </DownloadBar>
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

.button-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.angle-row {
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

.angle-slider {
  flex: 1;
  min-width: 180px;
  max-width: 460px;
}

.angle-input {
  width: 110px;
}

.unit-text {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.angle-note {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.bg-picker-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.bg-picker-label {
  font-size: 14px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}

@media (max-width: 768px) {
  .angle-slider {
    min-width: 140px;
    max-width: 100%;
  }
}
</style>
