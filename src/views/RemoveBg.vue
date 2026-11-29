<script setup lang="ts">
import {
  Back,
  Check,
  Delete,
  RefreshLeft,
  Scissor,
  Upload,
} from '@element-plus/icons-vue'
import { ElMessage, type UploadFile } from 'element-plus'
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import CanvasBrush from '@/components/CanvasBrush.vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import ImagePreview from '@/components/ImagePreview.vue'
import { formatBytes } from '@/core/download'
import { encodeCanvas } from '@/core/encode'
import { getImageInfo, loadImage } from '@/core/load'
import {
  applyTouchUp,
  compositeBackground,
  removeBackground,
  type BackgroundFill,
  type RemoveBgModel,
  type TouchUpMode,
} from '@/core/removeBg'
import { fitSize, resize } from '@/core/transform'
import type { ImageInfo } from '@/core/types'
import { getToolByPath } from '@/router'

const MAX_TOUCHUP_HISTORY = 10

const idPhotoSwatches = [
  { label: '白底', color: '#ffffff' },
  { label: '红底', color: '#d9001b' },
  { label: '蓝底', color: '#438edb' },
]

const tool = getToolByPath('/remove-bg')

const sourceFile = shallowRef<File | null>(null)
const originalCanvas = shallowRef<HTMLCanvasElement | null>(null)
const fgCanvas = shallowRef<HTMLCanvasElement | null>(null)
const compositedCanvas = shallowRef<HTMLCanvasElement | null>(null)
const fileInfo = ref<ImageInfo | null>(null)
const loading = ref(false)

const model = ref<RemoveBgModel>('isnet_quint8')
const running = ref(false)
const progressPercent = ref(0)
const progressLabel = ref('')

// Background options (non-destructive)
const bgType = ref<'transparent' | 'color' | 'image'>('transparent')
const bgColor = ref<string | null>('#ffffff')
const bgImageCanvas = shallowRef<HTMLCanvasElement | null>(null)
const bgImageThumb = ref('')
const bgImageName = ref('')

// Touch-up state
const touchUpOpen = ref(false)
const touchUpMode = ref<TouchUpMode>('erase')
const brushSize = ref(28)
const brushRef = ref<InstanceType<typeof CanvasBrush> | null>(null)
const hasMask = ref(false)
const canUndoStroke = ref(false)
const fgHistory = shallowRef<HTMLCanvasElement[]>([])

let isUnmounted = false

const brushOverlayColor = computed(() =>
  touchUpMode.value === 'keep' ? 'rgba(16, 185, 129, 0.45)' : 'rgba(255, 0, 80, 0.45)',
)

function currentBgFill(): BackgroundFill {
  if (bgType.value === 'color') {
    return { type: 'color', color: bgColor.value || '#ffffff' }
  }
  if (bgType.value === 'image' && bgImageCanvas.value) {
    return { type: 'image', image: bgImageCanvas.value }
  }
  return { type: 'transparent' }
}

function recomposite(): void {
  if (!fgCanvas.value) {
    compositedCanvas.value = null
    return
  }
  compositedCanvas.value = compositeBackground(fgCanvas.value, currentBgFill())
}

watch([fgCanvas, bgType, bgColor, bgImageCanvas], () => {
  recomposite()
})

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  loading.value = true
  try {
    const canvas = await loadImage(file)
    if (isUnmounted) return
    const info = getImageInfo(file, canvas)
    sourceFile.value = file
    originalCanvas.value = canvas
    fgCanvas.value = null
    compositedCanvas.value = null
    fgHistory.value = []
    fileInfo.value = info
    touchUpOpen.value = false
    brushSize.value = Math.min(
      160,
      Math.max(10, Math.round(Math.min(info.width, info.height) * 0.035)),
    )
    progressPercent.value = 0
    progressLabel.value = ''
  } catch (err) {
    if (isUnmounted) return
    const msg = err instanceof Error ? err.message : '图片加载失败'
    ElMessage.error(msg)
  } finally {
    if (!isUnmounted) {
      loading.value = false
    }
  }
}

async function prepareInputBlob(): Promise<Blob> {
  const file = sourceFile.value
  const orig = originalCanvas.value
  if (file && /^image\/(png|jpe?g|webp)$/i.test(file.type)) {
    return file
  }
  if (orig) {
    return encodeCanvas(orig, { format: 'png' })
  }
  if (file) {
    return file
  }
  throw new Error('请先上传图片')
}

async function handleStartRemoveBg(): Promise<void> {
  if (!originalCanvas.value || running.value) return
  running.value = true
  progressPercent.value = 0
  progressLabel.value = '准备中…'

  try {
    const inputBlob = await prepareInputBlob()
    const fg = await removeBackground(inputBlob, {
      model: model.value,
      onProgress: (ratio, label) => {
        if (isUnmounted) return
        progressPercent.value = Math.min(100, Math.max(0, Math.round(ratio * 100)))
        progressLabel.value = label
      },
    })
    if (isUnmounted) return
    fgHistory.value = []
    fgCanvas.value = fg
    ElMessage.success('抠图完成，可切换背景、修边或直接下载')
  } catch (err) {
    if (isUnmounted) return
    const msg = err instanceof Error ? err.message : '智能抠图失败，请检查网络或重试'
    ElMessage.error(msg)
  } finally {
    if (!isUnmounted) {
      running.value = false
    }
  }
}

async function handleBgImageChange(uploadFile: UploadFile): Promise<void> {
  const raw = uploadFile.raw
  if (!raw) return
  try {
    const canvas = await loadImage(raw)
    if (isUnmounted) return
    bgImageCanvas.value = canvas
    bgImageName.value = raw.name
    const fitted = fitSize(canvas.width, canvas.height, {
      width: 96,
      height: 96,
      keepRatio: true,
    })
    const thumb =
      canvas.width > 96 || canvas.height > 96
        ? resize(canvas, fitted.width, fitted.height)
        : canvas
    bgImageThumb.value = thumb.toDataURL('image/png')
    bgType.value = 'image'
  } catch (err) {
    const msg = err instanceof Error ? err.message : '背景图片加载失败'
    ElMessage.error(msg)
  }
}

function clearBgImage(): void {
  bgImageCanvas.value = null
  bgImageName.value = ''
  bgImageThumb.value = ''
}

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

function handleApplyTouchUp(): void {
  if (!fgCanvas.value || !originalCanvas.value || !brushRef.value) return
  if (!brushRef.value.hasMask()) {
    ElMessage.warning('请先在图片上涂抹需要修边的区域')
    return
  }
  const mask = brushRef.value.getMask()
  const nextHistory = [...fgHistory.value, fgCanvas.value]
  if (nextHistory.length > MAX_TOUCHUP_HISTORY) {
    nextHistory.shift()
  }
  fgHistory.value = nextHistory
  fgCanvas.value = applyTouchUp(fgCanvas.value, originalCanvas.value, mask, touchUpMode.value)
  brushRef.value.clear()
  syncBrushState()
  ElMessage.success('已应用修边')
}

function handleUndoTouchUp(): void {
  if (fgHistory.value.length === 0) return
  const nextHistory = [...fgHistory.value]
  const prev = nextHistory.pop()
  if (!prev) return
  fgHistory.value = nextHistory
  fgCanvas.value = prev
  brushRef.value?.clear()
  syncBrushState()
}

function handleRechoose(): void {
  if (running.value) return
  sourceFile.value = null
  originalCanvas.value = null
  fgCanvas.value = null
  compositedCanvas.value = null
  fgHistory.value = []
  fileInfo.value = null
  touchUpOpen.value = false
  progressPercent.value = 0
  progressLabel.value = ''
}

onUnmounted(() => {
  isUnmounted = true
})
</script>

<template>
  <div class="tool-page remove-bg-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '智能抠图' }}</h1>
        <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
      </div>

      <el-button
        v-if="originalCanvas"
        :icon="RefreshLeft"
        :disabled="running"
        @click="handleRechoose"
      >
        重新选择图片
      </el-button>
    </div>

    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="首次使用需从 IMG.LY CDN 下载模型文件（之后浏览器会缓存），图片本身不会上传。"
    />

    <ImageDropzone v-if="!originalCanvas && !loading" @files="handleFiles" />

    <el-card v-if="loading" shadow="never" class="loading-card">
      <div class="loading-text">正在本地解码图片，请稍候…</div>
    </el-card>

    <template v-if="originalCanvas && fileInfo && !loading">
      <el-card shadow="never" class="info-card">
        <el-descriptions :column="3" size="small" border>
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
            <span class="control-label">模型精度</span>
            <el-radio-group v-model="model" :disabled="running">
              <el-radio-button value="isnet_quint8">快速（约 40MB）</el-radio-button>
              <el-radio-button value="isnet_fp16">精细（约 80MB）</el-radio-button>
            </el-radio-group>

            <el-button
              type="primary"
              :icon="Scissor"
              :loading="running"
              @click="handleStartRemoveBg"
            >
              {{ fgCanvas ? '重新抠图' : '开始抠图' }}
            </el-button>
          </div>

          <div v-if="running" class="progress-block">
            <el-progress :percentage="progressPercent" :stroke-width="10" />
            <span class="progress-label">{{ progressLabel }} {{ progressPercent }}%</span>
          </div>
        </div>
      </el-card>

      <ImagePreview v-if="!compositedCanvas" :canvas="originalCanvas" />

      <template v-if="compositedCanvas">
        <el-card shadow="never" class="bg-card">
          <div class="controls-stack">
            <div class="control-row">
              <span class="control-label">背景设置</span>
              <el-radio-group v-model="bgType" size="small">
                <el-radio-button value="transparent">透明</el-radio-button>
                <el-radio-button value="color">纯色</el-radio-button>
                <el-radio-button value="image">自定义图片</el-radio-button>
              </el-radio-group>

              <template v-if="bgType === 'color'">
                <el-color-picker v-model="bgColor" />
                <div class="swatch-list">
                  <button
                    v-for="item in idPhotoSwatches"
                    :key="item.color"
                    type="button"
                    class="swatch-btn"
                    :class="{ 'is-active': bgColor?.toLowerCase() === item.color }"
                    @click="bgColor = item.color"
                  >
                    <span class="swatch-dot" :style="{ backgroundColor: item.color }" />
                    <span>{{ item.label }}</span>
                  </button>
                </div>
              </template>

              <template v-if="bgType === 'image'">
                <el-upload
                  :auto-upload="false"
                  :show-file-list="false"
                  accept="image/*,.heic,.heif,.tif,.tiff"
                  :on-change="handleBgImageChange"
                >
                  <el-button size="small" :icon="Upload">
                    {{ bgImageCanvas ? '更换背景图' : '上传背景图' }}
                  </el-button>
                </el-upload>
                <div v-if="bgImageThumb" class="bg-thumb-box">
                  <img :src="bgImageThumb" :alt="bgImageName" class="bg-thumb" />
                  <span class="bg-thumb-name">{{ bgImageName }}</span>
                  <el-button size="small" type="danger" text :icon="Delete" @click="clearBgImage">
                    移除
                  </el-button>
                </div>
              </template>
            </div>

            <div class="control-row">
              <span class="control-label">边缘修补</span>
              <el-switch v-model="touchUpOpen" active-text="开启画笔修边" />
              <span v-if="touchUpOpen" class="hint-text">
                绿色“保留”从原图恢复像素，红色“擦除”将像素设为透明
              </span>
            </div>

            <div v-if="touchUpOpen" class="control-row touchup-bar">
              <el-radio-group v-model="touchUpMode" size="small">
                <el-radio-button value="keep">保留</el-radio-button>
                <el-radio-button value="erase">擦除</el-radio-button>
              </el-radio-group>

              <div class="slider-inline">
                <span class="control-label">画笔大小</span>
                <el-slider v-model="brushSize" :min="4" :max="160" class="brush-slider" />
                <span class="value-text">{{ brushSize }} px</span>
              </div>

              <div class="touchup-actions">
                <el-button
                  size="small"
                  :icon="Back"
                  :disabled="!canUndoStroke"
                  @click="handleBrushUndo"
                >
                  撤销笔触
                </el-button>
                <el-button
                  size="small"
                  :icon="Delete"
                  :disabled="!hasMask"
                  @click="handleBrushClear"
                >
                  清除涂抹
                </el-button>
                <el-button
                  size="small"
                  :icon="RefreshLeft"
                  :disabled="fgHistory.length === 0"
                  @click="handleUndoTouchUp"
                >
                  撤销修边（{{ fgHistory.length }}）
                </el-button>
                <el-button
                  size="small"
                  type="primary"
                  :icon="Check"
                  :disabled="!hasMask"
                  @click="handleApplyTouchUp"
                >
                  应用修边
                </el-button>
              </div>
            </div>
          </div>
        </el-card>

        <div v-if="touchUpOpen" class="touchup-stage">
          <CanvasBrush
            ref="brushRef"
            :source="compositedCanvas"
            :brush-size="brushSize"
            mode="brush"
            :color="brushOverlayColor"
            @change="syncBrushState"
          />
        </div>

        <div class="section-header">抠图前后对比（拖动滑块查看效果）</div>
        <ImagePreview :canvas="compositedCanvas" :compare="originalCanvas" />

        <DownloadBar
          :canvas="compositedCanvas"
          :filename="fileInfo.name"
          default-format="png"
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
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}

.hint-text {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.progress-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.progress-label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.swatch-list {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.swatch-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.2s ease;
}

.swatch-btn:hover,
.swatch-btn.is-active {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}

.swatch-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid rgba(0, 0, 0, 0.2);
}

.bg-thumb-box {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.bg-thumb {
  width: 32px;
  height: 32px;
  object-fit: cover;
  border-radius: 4px;
  border: 1px solid var(--el-border-color-light);
}

.bg-thumb-name {
  font-size: 12px;
  color: var(--el-text-color-regular);
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.touchup-bar {
  padding-top: 8px;
  border-top: 1px dashed var(--el-border-color-lighter);
}

.slider-inline {
  display: flex;
  align-items: center;
  gap: 10px;
}

.brush-slider {
  width: 140px;
}

.value-text {
  min-width: 44px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.touchup-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}

.touchup-stage {
  border-radius: 10px;
  overflow: hidden;
}

.section-header {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
</style>
