<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { cloneCanvas, createCanvas } from '@/core/canvas'

const MAX_UNDO = 20

const props = withDefaults(
  defineProps<{
    source: HTMLCanvasElement
    /** Brush diameter in image pixels */
    brushSize: number
    mode: 'brush' | 'rect'
    color?: string
    erase?: boolean
  }>(),
  {
    color: 'rgba(255, 0, 80, 0.45)',
    erase: false,
  },
)

const emit = defineEmits<{
  change: []
}>()

const stageRef = ref<HTMLElement | null>(null)
const baseCanvasRef = ref<HTMLCanvasElement | null>(null)
const overlayCanvasRef = ref<HTMLCanvasElement | null>(null)

const displayWidth = ref(1)
const displayHeight = ref(1)
const displayScale = ref(1)

const cursorVisible = ref(false)
const cursorX = ref(0)
const cursorY = ref(0)

let maskCanvas: HTMLCanvasElement = createCanvas(props.source.width, props.source.height)
let undoStack: Uint8Array[] = []
let maskNonEmpty = false

let activePointerId: number | null = null
let isDrawing = false
let pendingSnapshot: Uint8Array | null = null
let lastImgPoint: { x: number; y: number } | null = null
let rectStart: { x: number; y: number } | null = null
let rectCurrent: { x: number; y: number } | null = null

let resizeObserver: ResizeObserver | null = null
let rafOverlayId: number | null = null

const cursorDiameter = computed(() => Math.max(4, props.brushSize * displayScale.value))

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val))
}

function captureAlphaSnapshot(canvas: HTMLCanvasElement): Uint8Array {
  const ctx = canvas.getContext('2d')
  if (!ctx) return new Uint8Array(canvas.width * canvas.height)
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const src = imgData.data
  const alpha = new Uint8Array(canvas.width * canvas.height)
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = src[i * 4 + 3] ?? 0
  }
  return alpha
}

function restoreAlphaSnapshot(canvas: HTMLCanvasElement, alpha: Uint8Array): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const expected = canvas.width * canvas.height
  if (alpha.length !== expected) return
  const imgData = ctx.createImageData(canvas.width, canvas.height)
  const dst = imgData.data
  for (let i = 0; i < expected; i++) {
    const a = alpha[i] ?? 0
    if (a > 0) {
      const idx = i * 4
      dst[idx] = 255
      dst[idx + 1] = 255
      dst[idx + 2] = 255
      dst[idx + 3] = a
    }
  }
  ctx.putImageData(imgData, 0, 0)
}

function computeMaskNonEmpty(): boolean {
  const ctx = maskCanvas.getContext('2d')
  if (!ctx) return false
  const data = ctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height).data
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 0) > 0) {
      return true
    }
  }
  return false
}

function pushUndoSnapshot(snapshot: Uint8Array): void {
  undoStack.push(snapshot)
  if (undoStack.length > MAX_UNDO) {
    undoStack.shift()
  }
}

function renderBaseCanvas(): void {
  const canvas = baseCanvasRef.value
  if (!canvas) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pixelW = Math.max(1, Math.round(displayWidth.value * dpr))
  const pixelH = Math.max(1, Math.round(displayHeight.value * dpr))
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW
    canvas.height = pixelH
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, pixelW, pixelH)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(props.source, 0, 0, pixelW, pixelH)
}

function renderOverlayCanvas(): void {
  const canvas = overlayCanvasRef.value
  if (!canvas) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pixelW = Math.max(1, Math.round(displayWidth.value * dpr))
  const pixelH = Math.max(1, Math.round(displayHeight.value * dpr))
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW
    canvas.height = pixelH
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.clearRect(0, 0, pixelW, pixelH)
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(maskCanvas, 0, 0, pixelW, pixelH)

  // Live rectangle preview while dragging
  if (isDrawing && props.mode === 'rect' && rectStart && rectCurrent) {
    const scaleX = pixelW / maskCanvas.width
    const scaleY = pixelH / maskCanvas.height
    const rx = Math.min(rectStart.x, rectCurrent.x) * scaleX
    const ry = Math.min(rectStart.y, rectCurrent.y) * scaleY
    const rw = Math.abs(rectCurrent.x - rectStart.x) * scaleX
    const rh = Math.abs(rectCurrent.y - rectStart.y) * scaleY

    if (props.erase) {
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(rx, ry, rw, rh)
    } else {
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(rx, ry, rw, rh)
    }
  }

  // Tint white mask with overlay color
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = props.color
  ctx.fillRect(0, 0, pixelW, pixelH)
  ctx.restore()

  // Draw crisp outline for active rectangle drag
  if (isDrawing && props.mode === 'rect' && rectStart && rectCurrent) {
    const scaleX = pixelW / maskCanvas.width
    const scaleY = pixelH / maskCanvas.height
    const rx = Math.min(rectStart.x, rectCurrent.x) * scaleX
    const ry = Math.min(rectStart.y, rectCurrent.y) * scaleY
    const rw = Math.abs(rectCurrent.x - rectStart.x) * scaleX
    const rh = Math.abs(rectCurrent.y - rectStart.y) * scaleY

    ctx.save()
    ctx.strokeStyle = props.erase ? '#ffffff' : 'rgba(255, 255, 255, 0.95)'
    ctx.lineWidth = Math.max(1, dpr)
    ctx.setLineDash([4 * dpr, 3 * dpr])
    ctx.strokeRect(rx, ry, rw, rh)
    ctx.restore()
  }
}

function scheduleOverlayRender(): void {
  if (rafOverlayId !== null) return
  rafOverlayId = window.requestAnimationFrame(() => {
    rafOverlayId = null
    renderOverlayCanvas()
  })
}

function updateLayout(): void {
  const stage = stageRef.value
  if (!stage) return
  const srcW = Math.max(1, props.source.width)
  const srcH = Math.max(1, props.source.height)

  const style = window.getComputedStyle(stage)
  const padX = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0)
  const padY = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0)

  const availW = Math.max(1, stage.clientWidth - padX)
  const maxStageH = Math.max(200, Math.floor(window.innerHeight * 0.7) - padY)

  const scale = Math.min(availW / srcW, maxStageH / srcH, 1)
  const nextW = Math.max(1, Math.round(srcW * scale))
  const nextH = Math.max(1, Math.round(srcH * scale))

  displayWidth.value = nextW
  displayHeight.value = nextH
  displayScale.value = nextW / srcW

  renderBaseCanvas()
  renderOverlayCanvas()
}

function toImageCoords(event: PointerEvent): { x: number; y: number } {
  const canvas = overlayCanvasRef.value
  if (!canvas) return { x: 0, y: 0 }
  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
  const relX = clamp((event.clientX - rect.left) / rect.width, 0, 1)
  const relY = clamp((event.clientY - rect.top) / rect.height, 0, 1)
  return {
    x: relX * maskCanvas.width,
    y: relY * maskCanvas.height,
  }
}

function updateCursor(event: PointerEvent): void {
  const canvas = overlayCanvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  cursorX.value = event.clientX - rect.left
  cursorY.value = event.clientY - rect.top
}

function drawBrushDot(x: number, y: number): void {
  const ctx = maskCanvas.getContext('2d')
  if (!ctx) return
  const radius = Math.max(0.5, props.brushSize / 2)
  ctx.save()
  ctx.globalCompositeOperation = props.erase ? 'destination-out' : 'source-over'
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawBrushSegment(
  from: { x: number; y: number },
  to: { x: number; y: number },
): void {
  const ctx = maskCanvas.getContext('2d')
  if (!ctx) return
  ctx.save()
  ctx.globalCompositeOperation = props.erase ? 'destination-out' : 'source-over'
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = Math.max(1, props.brushSize)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(to.x, to.y)
  ctx.stroke()
  ctx.restore()
}

function handlePointerEnter(event: PointerEvent): void {
  if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
    cursorVisible.value = true
    updateCursor(event)
  }
}

function handlePointerLeave(): void {
  if (!isDrawing) {
    cursorVisible.value = false
  }
}

function handlePointerDown(event: PointerEvent): void {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  const target = overlayCanvasRef.value
  if (!target) return

  event.preventDefault()
  activePointerId = event.pointerId
  target.setPointerCapture(event.pointerId)

  isDrawing = true
  pendingSnapshot = captureAlphaSnapshot(maskCanvas)
  updateCursor(event)
  cursorVisible.value = event.pointerType !== 'touch'

  const pt = toImageCoords(event)
  if (props.mode === 'brush') {
    lastImgPoint = pt
    drawBrushDot(pt.x, pt.y)
    scheduleOverlayRender()
  } else {
    rectStart = pt
    rectCurrent = pt
    scheduleOverlayRender()
  }
}

function handlePointerMove(event: PointerEvent): void {
  updateCursor(event)
  if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
    cursorVisible.value = true
  }
  if (!isDrawing || event.pointerId !== activePointerId) return

  event.preventDefault()
  const pt = toImageCoords(event)
  if (props.mode === 'brush') {
    if (lastImgPoint) {
      drawBrushSegment(lastImgPoint, pt)
    } else {
      drawBrushDot(pt.x, pt.y)
    }
    lastImgPoint = pt
    scheduleOverlayRender()
  } else {
    rectCurrent = pt
    scheduleOverlayRender()
  }
}

function finishStroke(event: PointerEvent, cancelled: boolean): void {
  if (!isDrawing || event.pointerId !== activePointerId) return
  const target = overlayCanvasRef.value
  if (target && target.hasPointerCapture(event.pointerId)) {
    target.releasePointerCapture(event.pointerId)
  }

  let committed = false
  if (cancelled) {
    if (pendingSnapshot) {
      restoreAlphaSnapshot(maskCanvas, pendingSnapshot)
    }
  } else if (props.mode === 'brush') {
    if (pendingSnapshot) {
      pushUndoSnapshot(pendingSnapshot)
    }
    committed = true
  } else if (props.mode === 'rect' && rectStart && rectCurrent) {
    const rx = Math.min(rectStart.x, rectCurrent.x)
    const ry = Math.min(rectStart.y, rectCurrent.y)
    const rw = Math.abs(rectCurrent.x - rectStart.x)
    const rh = Math.abs(rectCurrent.y - rectStart.y)
    if (rw >= 1 && rh >= 1) {
      if (pendingSnapshot) {
        pushUndoSnapshot(pendingSnapshot)
      }
      const ctx = maskCanvas.getContext('2d')
      if (ctx) {
        ctx.save()
        ctx.globalCompositeOperation = props.erase ? 'destination-out' : 'source-over'
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(rx, ry, rw, rh)
        ctx.restore()
      }
      committed = true
    }
  }

  isDrawing = false
  activePointerId = null
  pendingSnapshot = null
  lastImgPoint = null
  rectStart = null
  rectCurrent = null

  if (event.pointerType === 'touch') {
    cursorVisible.value = false
  }

  maskNonEmpty = computeMaskNonEmpty()
  renderOverlayCanvas()

  if (committed) {
    emit('change')
  }
}

function handlePointerUp(event: PointerEvent): void {
  finishStroke(event, false)
}

function handlePointerCancel(event: PointerEvent): void {
  finishStroke(event, true)
}

function getMask(): HTMLCanvasElement {
  return cloneCanvas(maskCanvas)
}

function clear(): void {
  const ctx = maskCanvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height)
  }
  undoStack = []
  maskNonEmpty = false
  renderOverlayCanvas()
  emit('change')
}

function undo(): void {
  const previous = undoStack.pop()
  if (!previous) return
  restoreAlphaSnapshot(maskCanvas, previous)
  maskNonEmpty = computeMaskNonEmpty()
  renderOverlayCanvas()
  emit('change')
}

function hasMask(): boolean {
  return maskNonEmpty
}

function canUndo(): boolean {
  return undoStack.length > 0
}

defineExpose({
  getMask,
  clear,
  undo,
  hasMask,
  canUndo,
})

watch(
  () => props.source,
  (nextSource) => {
    const dimChanged =
      maskCanvas.width !== nextSource.width || maskCanvas.height !== nextSource.height
    if (dimChanged) {
      maskCanvas = createCanvas(nextSource.width, nextSource.height)
      undoStack = []
      maskNonEmpty = false
      emit('change')
    }
    updateLayout()
  },
)

watch(
  () => props.color,
  () => {
    renderOverlayCanvas()
  },
)

onMounted(() => {
  updateLayout()
  if (typeof ResizeObserver === 'function' && stageRef.value) {
    resizeObserver = new ResizeObserver(() => {
      updateLayout()
    })
    resizeObserver.observe(stageRef.value)
  }
  window.addEventListener('resize', updateLayout)
})

onUnmounted(() => {
  if (rafOverlayId !== null) {
    window.cancelAnimationFrame(rafOverlayId)
    rafOverlayId = null
  }
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  window.removeEventListener('resize', updateLayout)
  maskCanvas.width = 0
  maskCanvas.height = 0
  undoStack = []
})
</script>

<template>
  <div ref="stageRef" class="canvas-brush-stage checkerboard-bg">
    <div
      class="canvas-brush-wrapper"
      :class="{ 'is-brush-mode': props.mode === 'brush', 'is-rect-mode': props.mode === 'rect' }"
      :style="{ width: `${displayWidth}px`, height: `${displayHeight}px` }"
    >
      <canvas ref="baseCanvasRef" class="brush-canvas base-canvas" />
      <canvas
        ref="overlayCanvasRef"
        class="brush-canvas overlay-canvas"
        @pointerenter="handlePointerEnter"
        @pointerleave="handlePointerLeave"
        @pointerdown="handlePointerDown"
        @pointermove="handlePointerMove"
        @pointerup="handlePointerUp"
        @pointercancel="handlePointerCancel"
      />
      <div
        v-if="props.mode === 'brush' && cursorVisible"
        class="brush-cursor"
        :class="{ 'is-erase': props.erase }"
        :style="{
          width: `${cursorDiameter}px`,
          height: `${cursorDiameter}px`,
          transform: `translate(${cursorX - cursorDiameter / 2}px, ${cursorY - cursorDiameter / 2}px)`,
        }"
      />
    </div>
  </div>
</template>

<style scoped>
.canvas-brush-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 240px;
  max-height: 70vh;
  padding: 16px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-light);
  overflow: hidden;
  user-select: none;
}

.canvas-brush-wrapper {
  position: relative;
  flex-shrink: 0;
  max-width: 100%;
  overflow: hidden;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.08);
}

@media (max-width: 768px) {
  .canvas-brush-stage {
    padding: 8px;
  }
}

.canvas-brush-wrapper.is-brush-mode {
  cursor: none;
}

.canvas-brush-wrapper.is-rect-mode {
  cursor: crosshair;
}

.brush-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.overlay-canvas {
  position: absolute;
  inset: 0;
  touch-action: none;
}

.brush-cursor {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: 50%;
  border: 1.5px solid #ffffff;
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.75),
    inset 0 0 0 1px rgba(0, 0, 0, 0.45);
  pointer-events: none;
  will-change: transform;
}

.brush-cursor.is-erase {
  border-style: dashed;
  background-color: rgba(255, 255, 255, 0.15);
}
</style>
