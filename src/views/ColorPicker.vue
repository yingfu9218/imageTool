<script setup lang="ts">
import { Aim, CopyDocument, Delete, RefreshLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import {
  formatColor,
  hexToRgb,
  medianCut,
  rgbToHex,
  type ColorFormat,
  type DominantColor,
  type RgbColor,
} from '@/core/color'
import { formatBytes } from '@/core/download'
import { getImageInfo, loadImage } from '@/core/load'
import { fitSize, resize } from '@/core/transform'
import type { ImageInfo } from '@/core/types'
import { getToolByPath } from '@/router'

interface EyeDropperResult {
  sRGBHex: string
}

interface EyeDropperInstance {
  open: () => Promise<EyeDropperResult>
}

interface EyeDropperConstructor {
  new (): EyeDropperInstance
}

interface PickedColorEntry {
  hex: string
  rgb: RgbColor
  rgbText: string
  hslText: string
}

const MAX_HISTORY = 20
const LOUPE_GRID = 11
const LOUPE_ZOOM = 10
const LOUPE_SIZE = LOUPE_GRID * LOUPE_ZOOM // 110px
const DOMINANT_MAX_SIDE = 200
const DOMINANT_COUNT = 6

const tool = getToolByPath('/color-picker')

const hasEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window

const sourceCanvas = shallowRef<HTMLCanvasElement | null>(null)
const fileInfo = ref<ImageInfo | null>(null)
const loading = ref(false)

const stageRef = ref<HTMLElement | null>(null)
const displayCanvasRef = ref<HTMLCanvasElement | null>(null)
const loupeCanvasRef = ref<HTMLCanvasElement | null>(null)

const displayWidth = ref(1)
const displayHeight = ref(1)

const hoverVisible = ref(false)
const hoverColor = ref<RgbColor>({ r: 0, g: 0, b: 0 })
const hoverX = ref(0)
const hoverY = ref(0)
const loupeLeft = ref(0)
const loupeTop = ref(0)

const history = ref<PickedColorEntry[]>([])
const dominantColors = ref<DominantColor[]>([])

let sourceImageData: ImageData | null = null
let resizeObserver: ResizeObserver | null = null
let activeTouchPointerId: number | null = null
let isUnmounted = false

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val))
}

function getPixelColor(x: number, y: number): RgbColor {
  const data = sourceImageData
  if (!data) return { r: 0, g: 0, b: 0 }
  const px = clamp(Math.floor(x), 0, data.width - 1)
  const py = clamp(Math.floor(y), 0, data.height - 1)
  const idx = (py * data.width + px) * 4
  return {
    r: data.data[idx] ?? 0,
    g: data.data[idx + 1] ?? 0,
    b: data.data[idx + 2] ?? 0,
  }
}

function addPickedColor(rgb: RgbColor): void {
  const hex = rgbToHex(rgb)
  const entry: PickedColorEntry = {
    hex,
    rgb: { ...rgb },
    rgbText: formatColor(rgb, 'rgb'),
    hslText: formatColor(rgb, 'hsl'),
  }
  const filtered = history.value.filter((item) => item.hex !== hex)
  history.value = [entry, ...filtered].slice(0, MAX_HISTORY)
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success(`已复制 ${text}`)
  } catch {
    ElMessage.error('复制失败，请检查浏览器剪贴板权限')
  }
}

function copyColor(rgb: RgbColor, fmt: ColorFormat): void {
  void copyText(formatColor(rgb, fmt))
}

function drawLoupe(imgX: number, imgY: number): void {
  const loupe = loupeCanvasRef.value
  const src = sourceCanvas.value
  if (!loupe || !src) return
  const ctx = loupe.getContext('2d')
  if (!ctx) return

  const half = Math.floor(LOUPE_GRID / 2)
  const cx = clamp(Math.floor(imgX), 0, src.width - 1)
  const cy = clamp(Math.floor(imgY), 0, src.height - 1)

  ctx.clearRect(0, 0, LOUPE_SIZE, LOUPE_SIZE)
  ctx.fillStyle = '#1e1e1e'
  ctx.fillRect(0, 0, LOUPE_SIZE, LOUPE_SIZE)

  const data = sourceImageData
  if (data) {
    for (let dy = -half; dy <= half; dy++) {
      const sy = cy + dy
      for (let dx = -half; dx <= half; dx++) {
        const sx = cx + dx
        const drawX = (dx + half) * LOUPE_ZOOM
        const drawY = (dy + half) * LOUPE_ZOOM
        if (sx >= 0 && sx < data.width && sy >= 0 && sy < data.height) {
          const idx = (sy * data.width + sx) * 4
          const r = data.data[idx] ?? 0
          const g = data.data[idx + 1] ?? 0
          const b = data.data[idx + 2] ?? 0
          const a = (data.data[idx + 3] ?? 255) / 255
          if (a < 1) {
            ctx.fillStyle = (dx + dy) % 2 === 0 ? '#ffffff' : '#cccccc'
            ctx.fillRect(drawX, drawY, LOUPE_ZOOM, LOUPE_ZOOM)
          }
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`
          ctx.fillRect(drawX, drawY, LOUPE_ZOOM, LOUPE_ZOOM)
        }
      }
    }
  }

  // Pixel grid lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
  ctx.lineWidth = 1
  for (let i = 1; i < LOUPE_GRID; i++) {
    const pos = i * LOUPE_ZOOM + 0.5
    ctx.beginPath()
    ctx.moveTo(pos, 0)
    ctx.lineTo(pos, LOUPE_SIZE)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(0, pos)
    ctx.lineTo(LOUPE_SIZE, pos)
    ctx.stroke()
  }

  // Center crosshair highlight
  const centerOrigin = half * LOUPE_ZOOM
  ctx.strokeStyle = '#000000'
  ctx.lineWidth = 2
  ctx.strokeRect(centerOrigin - 0.5, centerOrigin - 0.5, LOUPE_ZOOM + 1, LOUPE_ZOOM + 1)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1.2
  ctx.strokeRect(centerOrigin + 0.5, centerOrigin + 0.5, LOUPE_ZOOM - 1, LOUPE_ZOOM - 1)
}

function updateHoverFromEvent(event: PointerEvent): { imgX: number; imgY: number } | null {
  const canvas = displayCanvasRef.value
  const stage = stageRef.value
  const src = sourceCanvas.value
  if (!canvas || !stage || !src) return null

  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null

  const relX = clamp((event.clientX - rect.left) / rect.width, 0, 0.999999)
  const relY = clamp((event.clientY - rect.top) / rect.height, 0, 0.999999)
  const imgX = Math.floor(relX * src.width)
  const imgY = Math.floor(relY * src.height)

  hoverX.value = imgX
  hoverY.value = imgY
  hoverColor.value = getPixelColor(imgX, imgY)
  hoverVisible.value = true

  const stageRect = stage.getBoundingClientRect()
  const localX = event.clientX - stageRect.left
  const localY = event.clientY - stageRect.top
  const loupeBoxW = LOUPE_SIZE + 16
  const loupeBoxH = LOUPE_SIZE + 50
  const offset = 20

  let left = localX + offset
  let top = localY - loupeBoxH / 2
  if (left + loupeBoxW > stageRect.width - 8) {
    left = localX - loupeBoxW - offset
  }
  left = clamp(left, 8, Math.max(8, stageRect.width - loupeBoxW - 8))
  top = clamp(top, 8, Math.max(8, stageRect.height - loupeBoxH - 8))
  loupeLeft.value = left
  loupeTop.value = top

  void nextTick(() => {
    drawLoupe(imgX, imgY)
  })
  return { imgX, imgY }
}

function handlePointerEnter(event: PointerEvent): void {
  if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
    updateHoverFromEvent(event)
  }
}

function handlePointerMove(event: PointerEvent): void {
  if (event.pointerType === 'touch' && event.pointerId !== activeTouchPointerId) {
    return
  }
  updateHoverFromEvent(event)
}

function handlePointerLeave(): void {
  if (activeTouchPointerId === null) {
    hoverVisible.value = false
  }
}

function handlePointerDown(event: PointerEvent): void {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  const target = displayCanvasRef.value
  if (!target) return

  if (event.pointerType === 'touch') {
    event.preventDefault()
    activeTouchPointerId = event.pointerId
    target.setPointerCapture(event.pointerId)
    updateHoverFromEvent(event)
    return
  }

  const pos = updateHoverFromEvent(event)
  if (pos) {
    const picked = getPixelColor(pos.imgX, pos.imgY)
    addPickedColor(picked)
    ElMessage.success(`已取色 ${rgbToHex(picked)}`)
  }
}

function handlePointerUp(event: PointerEvent): void {
  if (event.pointerType !== 'touch' || event.pointerId !== activeTouchPointerId) return
  const target = displayCanvasRef.value
  if (target && target.hasPointerCapture(event.pointerId)) {
    target.releasePointerCapture(event.pointerId)
  }
  const pos = updateHoverFromEvent(event)
  if (pos) {
    const picked = getPixelColor(pos.imgX, pos.imgY)
    addPickedColor(picked)
    ElMessage.success(`已取色 ${rgbToHex(picked)}`)
  }
  activeTouchPointerId = null
  hoverVisible.value = false
}

function handlePointerCancel(event: PointerEvent): void {
  if (event.pointerId !== activeTouchPointerId) return
  activeTouchPointerId = null
  hoverVisible.value = false
}

function renderDisplayCanvas(): void {
  const src = sourceCanvas.value
  const stage = stageRef.value
  const display = displayCanvasRef.value
  if (!src || !stage || !display) return

  const style = window.getComputedStyle(stage)
  const padX =
    (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0)
  const padY =
    (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0)
  const availW = Math.max(160, stage.clientWidth - padX)
  const maxStageH = Math.max(240, Math.floor(window.innerHeight * 0.65) - padY)

  const scale = Math.min(availW / src.width, maxStageH / src.height, 1)
  const nextW = Math.max(1, Math.round(src.width * scale))
  const nextH = Math.max(1, Math.round(src.height * scale))
  displayWidth.value = nextW
  displayHeight.value = nextH

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pixelW = Math.max(1, Math.round(nextW * dpr))
  const pixelH = Math.max(1, Math.round(nextH * dpr))
  if (display.width !== pixelW || display.height !== pixelH) {
    display.width = pixelW
    display.height = pixelH
  }
  const ctx = display.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, pixelW, pixelH)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, pixelW, pixelH)
}

function extractDominantColors(canvas: HTMLCanvasElement): void {
  const needsScale = canvas.width > DOMINANT_MAX_SIDE || canvas.height > DOMINANT_MAX_SIDE
  let sampleCanvas = canvas
  if (needsScale) {
    const fitted = fitSize(canvas.width, canvas.height, {
      width: DOMINANT_MAX_SIDE,
      height: DOMINANT_MAX_SIDE,
      keepRatio: true,
    })
    sampleCanvas = resize(canvas, fitted.width, fitted.height)
  }
  const ctx = sampleCanvas.getContext('2d')
  if (ctx) {
    const imgData = ctx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height)
    dominantColors.value = medianCut(imgData.data, DOMINANT_COUNT)
  } else {
    dominantColors.value = []
  }
  if (needsScale) {
    sampleCanvas.width = 0
    sampleCanvas.height = 0
  }
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  loading.value = true
  try {
    const canvas = await loadImage(file)
    if (isUnmounted) return
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('无法读取图片像素数据')
    }
    sourceImageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    sourceCanvas.value = canvas
    fileInfo.value = getImageInfo(file, canvas)
    hoverVisible.value = false
    extractDominantColors(canvas)

    await nextTick()
    attachStageObserver()
    renderDisplayCanvas()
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

async function handleScreenEyeDropper(): Promise<void> {
  if (!hasEyeDropper) return
  const Ctor = (window as unknown as { EyeDropper: EyeDropperConstructor }).EyeDropper
  try {
    const dropper = new Ctor()
    const result = await dropper.open()
    const rgb = hexToRgb(result.sRGBHex)
    if (rgb) {
      addPickedColor(rgb)
      ElMessage.success(`已从屏幕取色 ${rgbToHex(rgb)}`)
    }
  } catch {
    // User cancelled EyeDropper
  }
}

function handleClearHistory(): void {
  history.value = []
}

function handleRechoose(): void {
  disconnectStageObserver()
  sourceCanvas.value = null
  sourceImageData = null
  fileInfo.value = null
  dominantColors.value = []
  hoverVisible.value = false
}

function attachStageObserver(): void {
  disconnectStageObserver()
  if (typeof ResizeObserver === 'function' && stageRef.value) {
    resizeObserver = new ResizeObserver(() => {
      renderDisplayCanvas()
    })
    resizeObserver.observe(stageRef.value)
  }
}

function disconnectStageObserver(): void {
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
}

onMounted(() => {
  window.addEventListener('resize', renderDisplayCanvas)
})

onUnmounted(() => {
  isUnmounted = true
  disconnectStageObserver()
  window.removeEventListener('resize', renderDisplayCanvas)
})
</script>

<template>
  <div class="tool-page color-picker-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '取色器' }}</h1>
        <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
      </div>

      <div class="top-actions">
        <el-button v-if="hasEyeDropper" type="primary" plain :icon="Aim" @click="handleScreenEyeDropper">
          屏幕取色
        </el-button>
        <el-button v-if="sourceCanvas" :icon="RefreshLeft" @click="handleRechoose">
          重新选择图片
        </el-button>
      </div>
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
          <el-descriptions-item label="图片尺寸">
            {{ fileInfo.width }} × {{ fileInfo.height }} px
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <div class="picker-stage-card">
        <div class="live-bar">
          <div class="live-swatch" :style="{ backgroundColor: rgbToHex(hoverColor) }" />
          <span class="live-code">{{ formatColor(hoverColor, 'hex') }}</span>
          <span class="live-code muted">{{ formatColor(hoverColor, 'rgb') }}</span>
          <span class="live-code muted">{{ formatColor(hoverColor, 'hsl') }}</span>
          <span v-if="hoverVisible" class="live-coords">
            ({{ hoverX }}, {{ hoverY }})
          </span>
          <span class="live-tip">移动光标放大查看像素，点击取色</span>
        </div>

        <div ref="stageRef" class="canvas-stage checkerboard-bg">
          <canvas
            ref="displayCanvasRef"
            class="picker-canvas"
            :style="{ width: `${displayWidth}px`, height: `${displayHeight}px` }"
            @pointerenter="handlePointerEnter"
            @pointermove="handlePointerMove"
            @pointerleave="handlePointerLeave"
            @pointerdown="handlePointerDown"
            @pointerup="handlePointerUp"
            @pointercancel="handlePointerCancel"
          />

          <div
            v-show="hoverVisible"
            class="loupe-box"
            :style="{ transform: `translate(${loupeLeft}px, ${loupeTop}px)` }"
          >
            <canvas
              ref="loupeCanvasRef"
              :width="LOUPE_SIZE"
              :height="LOUPE_SIZE"
              class="loupe-canvas"
            />
            <div class="loupe-readout">
              <span class="loupe-dot" :style="{ backgroundColor: rgbToHex(hoverColor) }" />
              <span class="loupe-hex">{{ rgbToHex(hoverColor) }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 主色调 -->
      <el-card v-if="dominantColors.length > 0" shadow="never" class="dominant-card">
        <template #header>
          <div class="card-header-row">
            <span class="card-title">主色调（Median-Cut 提取）</span>
            <span class="hint-text">点击色块复制 HEX，双击加入已取列表</span>
          </div>
        </template>

        <div class="dominant-grid">
          <button
            v-for="item in dominantColors"
            :key="rgbToHex(item)"
            type="button"
            class="dominant-item"
            @click="copyColor(item, 'hex')"
            @dblclick="addPickedColor(item)"
          >
            <span class="dominant-swatch" :style="{ backgroundColor: rgbToHex(item) }" />
            <span class="dominant-hex">{{ rgbToHex(item) }}</span>
            <span class="dominant-ratio">{{ (item.ratio * 100).toFixed(1) }}%</span>
          </button>
        </div>
      </el-card>
    </template>

    <!-- 已取颜色历史（屏幕取色时即使未上传图片也可查看） -->
    <el-card v-if="history.length > 0 || sourceCanvas" shadow="never" class="history-card">
      <template #header>
        <div class="card-header-row">
          <span class="card-title">已取颜色（{{ history.length }} / {{ MAX_HISTORY }}）</span>
          <el-button
            v-if="history.length > 0"
            size="small"
            text
            type="danger"
            :icon="Delete"
            @click="handleClearHistory"
          >
            清空记录
          </el-button>
        </div>
      </template>

      <div v-if="history.length === 0" class="empty-history">
        点击图片任意位置即可取色并记录在此处
      </div>

      <div v-else class="history-list">
        <div v-for="entry in history" :key="entry.hex" class="history-row">
          <span class="history-swatch" :style="{ backgroundColor: entry.hex }" />
          <div class="history-codes">
            <button
              type="button"
              class="code-chip"
              title="点击复制 HEX"
              @click="copyText(entry.hex)"
            >
              <span>{{ entry.hex }}</span>
              <el-icon :size="12"><CopyDocument /></el-icon>
            </button>
            <button
              type="button"
              class="code-chip"
              title="点击复制 RGB"
              @click="copyText(entry.rgbText)"
            >
              <span>{{ entry.rgbText }}</span>
              <el-icon :size="12"><CopyDocument /></el-icon>
            </button>
            <button
              type="button"
              class="code-chip"
              title="点击复制 HSL"
              @click="copyText(entry.hslText)"
            >
              <span>{{ entry.hslText }}</span>
              <el-icon :size="12"><CopyDocument /></el-icon>
            </button>
          </div>
        </div>
      </div>
    </el-card>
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

.picker-stage-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.live-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 8px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
}

.live-swatch {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: 1px solid rgba(0, 0, 0, 0.2);
  flex-shrink: 0;
}

.live-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 13px;
  color: var(--el-text-color-primary);
}

.live-code.muted {
  color: var(--el-text-color-regular);
}

.live-coords {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.live-tip {
  margin-left: auto;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.canvas-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 260px;
  max-height: 68vh;
  padding: 16px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-light);
  overflow: hidden;
  user-select: none;
}

.picker-canvas {
  display: block;
  cursor: crosshair;
  touch-action: none;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.08);
}

.loupe-box {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border-radius: 10px;
  background: rgba(20, 20, 22, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.25);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
  z-index: 5;
  will-change: transform;
}

.loupe-canvas {
  display: block;
  width: 110px;
  height: 110px;
  border-radius: 6px;
  image-rendering: pixelated;
}

.loupe-readout {
  display: flex;
  align-items: center;
  gap: 6px;
}

.loupe-dot {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.5);
}

.loupe-hex {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  color: #ffffff;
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

.dominant-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 12px;
}

.dominant-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    transform 0.15s ease;
}

.dominant-item:hover {
  border-color: var(--el-color-primary);
  transform: translateY(-1px);
}

.dominant-swatch {
  width: 100%;
  height: 44px;
  border-radius: 6px;
  border: 1px solid rgba(0, 0, 0, 0.12);
}

.dominant-hex {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.dominant-ratio {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.empty-history {
  padding: 16px 0;
  text-align: center;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.history-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.history-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
}

.history-swatch {
  width: 30px;
  height: 30px;
  border-radius: 6px;
  border: 1px solid rgba(0, 0, 0, 0.18);
  flex-shrink: 0;
}

.history-codes {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex: 1;
}

.code-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    color 0.2s ease;
}

.code-chip:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
</style>
