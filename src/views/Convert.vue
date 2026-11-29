<script setup lang="ts">
import { RefreshLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, ref, shallowRef } from 'vue'
import DownloadBar from '@/components/DownloadBar.vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import ImagePreview from '@/components/ImagePreview.vue'
import { flattenCanvas } from '@/core/canvas'
import { formatBytes } from '@/core/download'
import { getImageInfo, loadImage } from '@/core/load'
import type { ImageInfo, OutputFormat } from '@/core/types'
import { getToolByPath } from '@/router'

const tool = getToolByPath('/convert')

const sourceCanvas = shallowRef<HTMLCanvasElement | null>(null)
const fileInfo = ref<ImageInfo | null>(null)
const loading = ref(false)
const defaultFormat = ref<OutputFormat>('jpeg')
const targetFormat = ref<OutputFormat>('jpeg')
const jpegBg = ref<string | null>('#ffffff')

const effectiveBg = computed(() => jpegBg.value || '#ffffff')

const previewCanvas = computed<HTMLCanvasElement | null>(() => {
  if (!sourceCanvas.value) return null
  if (targetFormat.value === 'jpeg') {
    return flattenCanvas(sourceCanvas.value, effectiveBg.value)
  }
  return sourceCanvas.value
})

function suggestTargetFormat(mime: string, name: string): OutputFormat {
  const lower = `${mime} ${name}`.toLowerCase()
  if (lower.includes('jpeg') || lower.includes('.jpg') || lower.includes('.jpeg')) {
    return 'png'
  }
  return 'jpeg'
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  loading.value = true
  try {
    const canvas = await loadImage(file)
    const info = getImageInfo(file, canvas)
    const suggested = suggestTargetFormat(info.type, info.name)
    sourceCanvas.value = canvas
    fileInfo.value = info
    defaultFormat.value = suggested
    targetFormat.value = suggested
  } catch (err) {
    const msg = err instanceof Error ? err.message : '图片加载失败'
    ElMessage.error(msg)
  } finally {
    loading.value = false
  }
}

function handleFormatChange(nextFormat: OutputFormat): void {
  targetFormat.value = nextFormat
}

function handleReset(): void {
  sourceCanvas.value = null
  fileInfo.value = null
}
</script>

<template>
  <div class="tool-page convert-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? '格式转换' }}</h1>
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
        <el-descriptions :column="4" size="small" border>
          <el-descriptions-item label="文件名">
            <span class="file-name">{{ fileInfo.name }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="原始类型">
            {{ fileInfo.type }}
          </el-descriptions-item>
          <el-descriptions-item label="原始大小">
            {{ formatBytes(fileInfo.size) }}
          </el-descriptions-item>
          <el-descriptions-item label="图片尺寸">
            {{ fileInfo.width }} × {{ fileInfo.height }} px
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <ImagePreview :canvas="previewCanvas" />

      <DownloadBar
        :canvas="sourceCanvas"
        :filename="fileInfo.name"
        :default-format="defaultFormat"
        :background="effectiveBg"
        @format-change="handleFormatChange"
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
</style>
