<script setup lang="ts">
import { Delete, Link, RefreshLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import { useIsMobile } from '@/composables/useIsMobile'
import { stripExtension } from '@/core/batch'
import { downloadBlob, formatBytes } from '@/core/download'
import { encodeCanvas, extOf } from '@/core/encode'
import { formatRawValue, readExif, type ExifSummary } from '@/core/exif'
import { loadImage } from '@/core/load'
import type { OutputFormat } from '@/core/types'
import { getToolByPath } from '@/router'

interface RawExifRow {
  key: string
  value: string
}

const tool = getToolByPath('/exif')
const isMobile = useIsMobile()

const currentFile = shallowRef<File | null>(null)
const exifSummary = ref<ExifSummary | null>(null)
const loading = ref(false)
const cleaning = ref(false)
const cleanedSize = ref<number | null>(null)
const rawCollapse = ref<string[]>([])

let isUnmounted = false

const rawRows = computed<RawExifRow[]>(() => {
  const raw = exifSummary.value?.raw
  if (!raw) return []
  return Object.entries(raw)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, val]) => ({
      key,
      value: formatRawValue(val),
    }))
})

const osmUrl = computed(() => {
  const gps = exifSummary.value?.gps
  if (!gps) return ''
  const lat = gps.latitudeText
  const lon = gps.longitudeText
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`
})

const amapUrl = computed(() => {
  const gps = exifSummary.value?.gps
  if (!gps) return ''
  return `https://uri.amap.com/marker?position=${gps.longitudeText},${gps.latitudeText}`
})

function resolveCleanFormat(file: File): OutputFormat {
  const mime = file.type.toLowerCase()
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpeg'
  if (mime === 'image/png') return 'png'
  if (mime === 'image/webp') return 'webp'

  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'jpg' || ext === 'jpeg') return 'jpeg'
  if (ext === 'png') return 'png'
  if (ext === 'webp') return 'webp'
  return 'jpeg'
}

async function handleFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  loading.value = true
  cleanedSize.value = null
  rawCollapse.value = []
  try {
    const summary = await readExif(file)
    if (isUnmounted) return
    currentFile.value = file
    exifSummary.value = summary
  } catch (err) {
    if (isUnmounted) return
    const msg = err instanceof Error ? err.message : 'EXIF 信息解析失败'
    ElMessage.error(msg)
  } finally {
    if (!isUnmounted) {
      loading.value = false
    }
  }
}

async function handleCleanAndDownload(): Promise<void> {
  const file = currentFile.value
  if (!file || cleaning.value) return

  cleaning.value = true
  try {
    const canvas = await loadImage(file)
    if (isUnmounted) {
      canvas.width = 0
      canvas.height = 0
      return
    }
    const format = resolveCleanFormat(file)
    const blob = await encodeCanvas(canvas, {
      format,
      quality: format === 'png' ? undefined : 0.95,
    })
    canvas.width = 0
    canvas.height = 0
    if (isUnmounted) return

    cleanedSize.value = blob.size
    const cleanName = `${stripExtension(file.name)}_clean.${extOf(format)}`
    downloadBlob(blob, cleanName)
    ElMessage.success(`已清除元数据并导出 ${cleanName}（${formatBytes(blob.size)}）`)
  } catch (err) {
    if (isUnmounted) return
    const msg = err instanceof Error ? err.message : '清除元数据失败'
    ElMessage.error(msg)
  } finally {
    if (!isUnmounted) {
      cleaning.value = false
    }
  }
}

function handleRechoose(): void {
  if (cleaning.value) return
  currentFile.value = null
  exifSummary.value = null
  cleanedSize.value = null
  rawCollapse.value = []
}

onUnmounted(() => {
  isUnmounted = true
  currentFile.value = null
  exifSummary.value = null
})
</script>

<template>
  <div class="tool-page exif-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? 'EXIF 信息' }}</h1>
        <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
      </div>

      <el-button v-if="currentFile" :icon="RefreshLeft" :disabled="cleaning" @click="handleRechoose">
        重新选择图片
      </el-button>
    </div>

    <ImageDropzone v-if="!currentFile && !loading" @files="handleFiles" />

    <el-card v-if="loading" shadow="never" class="loading-card">
      <div class="loading-text">正在解析图片元数据，请稍候…</div>
    </el-card>

    <template v-if="currentFile && !loading">
      <el-alert
        v-if="exifSummary?.gps"
        type="warning"
        :closable="false"
        show-icon
        title="此照片包含拍摄位置，分享前建议清除"
      />

      <el-card shadow="never" class="summary-bar">
        <div class="file-action-row">
          <div class="file-meta">
            <span class="file-name">{{ currentFile.name }}</span>
            <el-tag size="small" type="info" effect="plain">
              原始大小：{{ formatBytes(currentFile.size) }}
            </el-tag>
            <el-tag v-if="cleanedSize !== null" size="small" type="success" effect="plain">
              清除后大小：{{ formatBytes(cleanedSize) }}
            </el-tag>
          </div>

          <el-button
            type="primary"
            :icon="Delete"
            :loading="cleaning"
            @click="handleCleanAndDownload"
          >
            清除元数据并下载
          </el-button>
        </div>
      </el-card>

      <el-card v-if="!exifSummary" shadow="never">
        <el-empty description="未检测到 EXIF 信息（该图片可能不含元数据或已被清除）" :image-size="88" />
      </el-card>

      <template v-else>
        <el-card shadow="never">
          <el-descriptions title="基本信息" :column="isMobile ? 1 : 2" border size="small">
            <el-descriptions-item label="相机制造商">
              {{ exifSummary.basic.make ?? '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="相机型号">
              {{ exifSummary.basic.model ?? '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="镜头">
              {{ exifSummary.basic.lens ?? '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="处理软件">
              {{ exifSummary.basic.software ?? '—' }}
            </el-descriptions-item>
          </el-descriptions>
        </el-card>

        <el-card shadow="never">
          <el-descriptions title="拍摄参数" :column="isMobile ? 1 : 3" border size="small">
            <el-descriptions-item label="曝光时间">
              {{ exifSummary.shooting.exposureTime ?? '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="光圈">
              {{ exifSummary.shooting.fNumber ?? '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="ISO">
              {{ exifSummary.shooting.iso ?? '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="焦距">
              {{ exifSummary.shooting.focalLength ?? '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="闪光灯">
              {{ exifSummary.shooting.flash ?? '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="白平衡">
              {{ exifSummary.shooting.whiteBalance ?? '—' }}
            </el-descriptions-item>
          </el-descriptions>
        </el-card>

        <el-card shadow="never">
          <el-descriptions title="时间" :column="1" border size="small">
            <el-descriptions-item label="拍摄时间">
              {{ exifSummary.time.dateTimeOriginal ?? '—' }}
            </el-descriptions-item>
          </el-descriptions>
        </el-card>

        <el-card shadow="never">
          <el-descriptions title="图像" :column="isMobile ? 1 : 2" border size="small">
            <el-descriptions-item label="宽度">
              {{ exifSummary.image.width ? `${exifSummary.image.width} px` : '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="高度">
              {{ exifSummary.image.height ? `${exifSummary.image.height} px` : '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="方向">
              {{ exifSummary.image.orientation ?? '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="色彩空间">
              {{ exifSummary.image.colorSpace ?? '—' }}
            </el-descriptions-item>
          </el-descriptions>
        </el-card>

        <el-card v-if="exifSummary.gps" shadow="never">
          <el-descriptions title="GPS 位置信息" :column="isMobile ? 1 : 3" border size="small">
            <el-descriptions-item label="纬度">
              <span class="mono-num">{{ exifSummary.gps.latitudeText }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="经度">
              <span class="mono-num">{{ exifSummary.gps.longitudeText }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="海拔">
              {{ exifSummary.gps.altitude ?? '—' }}
            </el-descriptions-item>
          </el-descriptions>

          <div class="map-links">
            <a
              :href="osmUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="map-link-btn"
            >
              <el-icon><Link /></el-icon>
              <span>在 OpenStreetMap 中查看</span>
            </a>
            <a
              :href="amapUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="map-link-btn"
            >
              <el-icon><Link /></el-icon>
              <span>在高德地图中查看</span>
            </a>
          </div>
        </el-card>

        <el-card shadow="never">
          <el-collapse v-model="rawCollapse" class="raw-collapse">
            <el-collapse-item :title="`全部字段（${rawRows.length} 项）`" name="all">
              <el-table :data="rawRows" size="small" border max-height="420">
                <el-table-column
                  prop="key"
                  label="字段名"
                  :width="isMobile ? 130 : 240"
                  show-overflow-tooltip
                />
                <el-table-column prop="value" label="字段值">
                  <template #default="{ row }">
                    <span class="raw-val">{{ row.value }}</span>
                  </template>
                </el-table-column>
              </el-table>
            </el-collapse-item>
          </el-collapse>
        </el-card>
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

.file-action-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}

.file-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.file-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  word-break: break-all;
}

.mono-num {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

.map-links {
  margin-top: 14px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.map-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid var(--el-color-primary-light-5);
  color: var(--el-color-primary);
  font-size: 13px;
  transition: background-color 0.2s ease;
}

.map-link-btn:hover {
  background-color: var(--el-color-primary-light-9);
}

.raw-collapse {
  border-top: none;
  border-bottom: none;
}

.raw-val {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}
</style>
