<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

const props = defineProps<{
  canvas?: HTMLCanvasElement | null
  src?: string
  compare?: HTMLCanvasElement | null
}>()

const mainCanvasRef = ref<HTMLCanvasElement | null>(null)
const compareCanvasRef = ref<HTMLCanvasElement | null>(null)
const compareStageRef = ref<HTMLElement | null>(null)

const imgWidth = ref(0)
const imgHeight = ref(0)
const splitPercent = ref(50)
const isDraggingHandle = ref(false)

const isCompareMode = computed(() => Boolean(props.canvas && props.compare))

const dimensions = computed(() => {
  if (props.canvas) {
    return { width: props.canvas.width, height: props.canvas.height }
  }
  if (imgWidth.value > 0 && imgHeight.value > 0) {
    return { width: imgWidth.value, height: imgHeight.value }
  }
  return null
})

function drawSourceToTarget(
  source: HTMLCanvasElement | null | undefined,
  target: HTMLCanvasElement | null,
): void {
  if (!source || !target) return
  target.width = source.width
  target.height = source.height
  const ctx = target.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, target.width, target.height)
  ctx.drawImage(source, 0, 0)
}

function renderCanvases(): void {
  drawSourceToTarget(props.canvas, mainCanvasRef.value)
  if (isCompareMode.value) {
    drawSourceToTarget(props.compare, compareCanvasRef.value)
  }
}

function handleImgLoad(event: Event): void {
  const img = event.target as HTMLImageElement
  imgWidth.value = img.naturalWidth
  imgHeight.value = img.naturalHeight
}

function updateSplitFromClientX(clientX: number): void {
  const stage = compareStageRef.value
  if (!stage) return
  const rect = stage.getBoundingClientRect()
  if (rect.width <= 0) return
  const ratio = ((clientX - rect.left) / rect.width) * 100
  splitPercent.value = Math.min(100, Math.max(0, ratio))
}

function handlePointerDown(event: PointerEvent): void {
  isDraggingHandle.value = true
  ;(event.currentTarget as HTMLElement | null)?.setPointerCapture(event.pointerId)
  updateSplitFromClientX(event.clientX)
}

function handlePointerMove(event: PointerEvent): void {
  if (!isDraggingHandle.value) return
  updateSplitFromClientX(event.clientX)
}

function handlePointerUp(event: PointerEvent): void {
  if (!isDraggingHandle.value) return
  isDraggingHandle.value = false
  ;(event.currentTarget as HTMLElement | null)?.releasePointerCapture(event.pointerId)
}

function handleSliderKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    splitPercent.value = Math.max(0, splitPercent.value - 2)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    splitPercent.value = Math.min(100, splitPercent.value + 2)
  }
}

watch(
  [() => props.canvas, () => props.compare],
  () => {
    renderCanvases()
  },
  { flush: 'post' },
)

watch(
  () => props.src,
  () => {
    imgWidth.value = 0
    imgHeight.value = 0
  },
)

onMounted(() => {
  renderCanvases()
})
</script>

<template>
  <div class="image-preview">
    <div class="preview-stage checkerboard-bg">
      <div
        v-if="isCompareMode"
        ref="compareStageRef"
        class="compare-wrapper"
        @pointerdown="handlePointerDown"
        @pointermove="handlePointerMove"
        @pointerup="handlePointerUp"
        @pointercancel="handlePointerUp"
      >
        <canvas ref="mainCanvasRef" class="preview-media compare-base" />
        <canvas
          ref="compareCanvasRef"
          class="preview-media compare-overlay"
          :style="{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }"
        />
        <span class="compare-label label-left">原图</span>
        <span class="compare-label label-right">结果</span>
        <div
          class="compare-divider"
          :style="{ left: `${splitPercent}%` }"
          role="slider"
          tabindex="0"
          aria-label="原图与结果对比滑块"
          :aria-valuenow="Math.round(splitPercent)"
          aria-valuemin="0"
          aria-valuemax="100"
          @keydown="handleSliderKeydown"
        >
          <span class="compare-handle">⇄</span>
        </div>
      </div>

      <canvas v-else-if="props.canvas" ref="mainCanvasRef" class="preview-media" />

      <img
        v-else-if="props.src"
        :src="props.src"
        alt="图片预览"
        class="preview-media"
        @load="handleImgLoad"
      />

      <el-empty v-else description="暂无预览图片" :image-size="72" />
    </div>

    <div v-if="dimensions" class="preview-meta">
      <el-tag size="small" type="info" effect="plain">
        {{ dimensions.width }} × {{ dimensions.height }} px
      </el-tag>
    </div>
  </div>
</template>

<style scoped>
.image-preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preview-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 240px;
  max-height: 520px;
  padding: 16px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-light);
  overflow: hidden;
}

.preview-media {
  display: block;
  max-width: 100%;
  max-height: 484px;
  width: auto;
  height: auto;
  object-fit: contain;
  user-select: none;
}

.compare-wrapper {
  position: relative;
  display: inline-flex;
  max-width: 100%;
  max-height: 484px;
  cursor: ew-resize;
  touch-action: none;
  user-select: none;
}

.compare-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.compare-label {
  position: absolute;
  top: 10px;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 12px;
  color: #ffffff;
  background-color: rgba(0, 0, 0, 0.55);
  pointer-events: none;
}

.label-left {
  left: 10px;
}

.label-right {
  right: 10px;
}

.compare-divider {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background-color: #ffffff;
  box-shadow: 0 0 6px rgba(0, 0, 0, 0.45);
  transform: translateX(-50%);
}

.compare-handle {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  background-color: var(--el-bg-color);
  border: 2px solid var(--el-color-primary);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
}

.preview-meta {
  display: flex;
  justify-content: flex-end;
}
</style>
