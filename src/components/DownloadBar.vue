<script setup lang="ts">
import { CopyDocument, Download } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import {
  copyImageToClipboard,
  downloadBlob,
  formatBytes,
  replaceExt,
} from '@/core/download'
import { encodeCanvas, extOf, isFormatSupported } from '@/core/encode'
import type { OutputFormat } from '@/core/types'

const props = withDefaults(
  defineProps<{
    canvas: HTMLCanvasElement | null
    filename: string
    defaultFormat?: OutputFormat
    showQuality?: boolean
    background?: string
    /** Optional lazy full-res canvas producer used at export time instead of `canvas` */
    renderCanvas?: () => HTMLCanvasElement | Promise<HTMLCanvasElement> | null
    /** Bump when export parameters change so cached encoded size clears */
    revision?: number | string
  }>(),
  {
    defaultFormat: 'png',
    showQuality: true,
    background: '#ffffff',
  },
)

const emit = defineEmits<{
  'format-change': [format: OutputFormat]
  encoded: [blob: Blob]
}>()

defineSlots<{
  extra?: (props: { format: OutputFormat }) => unknown
}>()

const formatOptions: { label: string; value: OutputFormat }[] = [
  { label: 'JPG', value: 'jpeg' },
  { label: 'PNG', value: 'png' },
  { label: 'WebP', value: 'webp' },
  { label: 'AVIF', value: 'avif' },
]

const supportedFormats = reactive<Record<OutputFormat, boolean>>({
  jpeg: true,
  png: true,
  webp: true,
  avif: true,
})

let isUnmounted = false

const format = ref<OutputFormat>(props.defaultFormat)
const quality = ref(85)
const downloading = ref(false)
const copying = ref(false)
const encodedSize = ref<number | null>(null)

const isBusy = computed(() => downloading.value || copying.value)
const showQualitySlider = computed(() => props.showQuality && format.value !== 'png')
const formattedSize = computed(() =>
  encodedSize.value === null ? '' : formatBytes(encodedSize.value),
)

function optionLabel(item: { label: string; value: OutputFormat }): string {
  return supportedFormats[item.value] ? item.label : `${item.label}（当前浏览器不支持）`
}

onMounted(() => {
  void Promise.all(
    formatOptions.map(async (item) => {
      const supported = await isFormatSupported(item.value)
      if (!isUnmounted) {
        supportedFormats[item.value] = supported
      }
    }),
  ).then(() => {
    if (isUnmounted) return
    if (!supportedFormats[format.value]) {
      const fallback = formatOptions.find((item) => supportedFormats[item.value])
      if (fallback) {
        format.value = fallback.value
      }
    }
  })
})

onUnmounted(() => {
  isUnmounted = true
})

watch(
  () => props.defaultFormat,
  (nextFormat) => {
    format.value = nextFormat
  },
)

watch(format, (nextFormat) => {
  encodedSize.value = null
  emit('format-change', nextFormat)
})

watch([() => props.canvas, quality, () => props.background, () => props.revision], () => {
  encodedSize.value = null
})

function handleQualityChange(val: number | number[]): void {
  quality.value = Array.isArray(val) ? (val[0] ?? 85) : val
}

async function encodeCurrent(): Promise<Blob> {
  const target = props.renderCanvas ? await props.renderCanvas() : props.canvas
  if (!target) {
    throw new Error('请先上传图片')
  }
  const blob = await encodeCanvas(target, {
    format: format.value,
    quality: format.value === 'png' ? undefined : quality.value / 100,
    background: props.background,
  })
  encodedSize.value = blob.size
  emit('encoded', blob)
  return blob
}

async function handleDownload(): Promise<void> {
  if (!props.canvas || isBusy.value) return
  downloading.value = true
  try {
    const blob = await encodeCurrent()
    const targetName = replaceExt(props.filename || 'image', extOf(format.value))
    downloadBlob(blob, targetName)
    ElMessage.success(`已导出 ${targetName}（${formatBytes(blob.size)}）`)
  } catch (err) {
    const msg = err instanceof Error ? err.message : '图片导出失败'
    ElMessage.error(msg)
  } finally {
    downloading.value = false
  }
}

async function handleCopy(): Promise<void> {
  if (!props.canvas || isBusy.value) return
  copying.value = true
  try {
    const blob = await encodeCurrent()
    await copyImageToClipboard(blob)
    ElMessage.success('已复制到剪贴板')
  } catch (err) {
    const msg = err instanceof Error ? err.message : '复制失败，请检查浏览器剪贴板权限'
    ElMessage.error(msg)
  } finally {
    copying.value = false
  }
}
</script>

<template>
  <el-card shadow="never" class="download-bar-card">
    <div class="download-bar">
      <div class="bar-controls">
        <div class="control-item">
          <span class="control-label">输出格式</span>
          <el-select v-model="format" class="format-select" :disabled="isBusy">
            <el-option
              v-for="item in formatOptions"
              :key="item.value"
              :label="optionLabel(item)"
              :value="item.value"
              :disabled="!supportedFormats[item.value]"
            />
          </el-select>
        </div>

        <div v-if="showQualitySlider" class="control-item quality-item">
          <span class="control-label">画质</span>
          <el-slider
            :model-value="quality"
            :min="1"
            :max="100"
            :disabled="isBusy"
            class="quality-slider"
            @update:model-value="handleQualityChange"
          />
          <span class="quality-value">{{ quality }}%</span>
        </div>

        <slot name="extra" :format="format" />
      </div>

      <div class="bar-actions">
        <el-tag v-if="formattedSize" type="info" effect="plain">
          编码后大小：{{ formattedSize }}
        </el-tag>
        <el-button
          type="primary"
          :icon="Download"
          :loading="downloading"
          :disabled="!props.canvas || copying"
          @click="handleDownload"
        >
          下载
        </el-button>
        <el-button
          :icon="CopyDocument"
          :loading="copying"
          :disabled="!props.canvas || downloading"
          @click="handleCopy"
        >
          复制到剪贴板
        </el-button>
      </div>
    </div>
  </el-card>
</template>

<style scoped>
.download-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.bar-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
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

.quality-item {
  min-width: 220px;
}

.quality-slider {
  width: 130px;
}

.quality-value {
  min-width: 38px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}

.bar-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

@media (max-width: 768px) {
  .download-bar {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }

  .bar-controls {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }

  .control-item {
    width: 100%;
    flex-wrap: wrap;
  }

  .format-select {
    flex: 1;
    width: auto;
    min-width: 120px;
  }

  .quality-item {
    min-width: 0;
    width: 100%;
  }

  .quality-slider {
    flex: 1;
    width: auto;
    min-width: 120px;
  }

  .bar-actions {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
  }

  .bar-actions :deep(.el-button) {
    width: 100%;
    margin-left: 0;
  }
}
</style>
