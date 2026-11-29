<script setup lang="ts">
import { CopyDocument, Download, RefreshLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, nextTick, onUnmounted, ref, shallowRef } from 'vue'
import ImageDropzone from '@/components/ImageDropzone.vue'
import ImagePreview from '@/components/ImagePreview.vue'
import { useImageLoader } from '@/composables/useImageLoader'
import { useIsMobile } from '@/composables/useIsMobile'
import {
  type Base64Style,
  blobToDataUrl,
  dataUrlToBlob,
  extFromMime,
  formatBase64,
} from '@/core/base64'
import { downloadBlob, formatBytes } from '@/core/download'
import { getToolByPath } from '@/router'

const LARGE_FILE_THRESHOLD = 2 * 1024 * 1024

const tool = getToolByPath('/base64')
const isMobile = useIsMobile()

const activeTab = ref<'encode' | 'decode'>('encode')

// Tab 1: Image -> Base64
const {
  canvas: encodeCanvas,
  info: encodeInfo,
  loading: encodeLoading,
  load: loadEncodeImage,
  reset: resetEncodeImage,
} = useImageLoader()
const encodeDataUrl = ref('')
const outputStyle = ref<Base64Style>('dataurl')

const formattedOutput = computed(() =>
  encodeDataUrl.value ? formatBase64(encodeDataUrl.value, outputStyle.value) : '',
)

const outputByteSize = computed(() =>
  formattedOutput.value ? new TextEncoder().encode(formattedOutput.value).byteLength : 0,
)

const isLargeFile = computed(
  () => encodeInfo.value !== null && encodeInfo.value.size > LARGE_FILE_THRESHOLD,
)

async function handleEncodeFiles(files: File[]): Promise<void> {
  const file = files[0]
  if (!file) return

  const [loaded, dataUrl] = await Promise.all([
    loadEncodeImage(file),
    blobToDataUrl(file).catch(() => ''),
  ])
  if (!loaded || isUnmounted) return
  if (!dataUrl) {
    ElMessage.error('读取图片为 Base64 失败')
    resetEncodeImage()
    return
  }
  encodeDataUrl.value = dataUrl

  if (file.size > LARGE_FILE_THRESHOLD) {
    ElMessage.warning('图片超过 2 MB，Base64 编码后体积会增加约 33%，不建议直接内嵌使用')
  }
}

function handleResetEncode(): void {
  resetEncodeImage()
  encodeDataUrl.value = ''
}

async function handleCopyOutput(): Promise<void> {
  if (!formattedOutput.value) return
  try {
    await navigator.clipboard.writeText(formattedOutput.value)
    ElMessage.success('已复制到剪贴板')
  } catch {
    ElMessage.error('复制失败，请检查浏览器剪贴板权限或手动复制')
  }
}

// Tab 2: Base64 -> Image
const decodeInput = ref('')
const decodeError = ref('')
const decodedBlob = shallowRef<Blob | null>(null)
const decodedUrl = ref('')
const decodedWidth = ref(0)
const decodedHeight = ref(0)
const decoding = ref(false)
let isUnmounted = false

function revokeDecodedUrl(): void {
  if (decodedUrl.value) {
    URL.revokeObjectURL(decodedUrl.value)
    decodedUrl.value = ''
  }
}

function clearDecodeResult(): void {
  revokeDecodedUrl()
  decodedBlob.value = null
  decodedWidth.value = 0
  decodedHeight.value = 0
}

function probeImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      })
    }
    img.onerror = () => {
      reject(new Error('Base64 解码成功，但数据不是浏览器支持的图片格式'))
    }
    img.src = url
  })
}

async function handleParseBase64(): Promise<void> {
  decodeError.value = ''
  clearDecodeResult()

  const raw = decodeInput.value.trim()
  if (!raw) {
    decodeError.value = '请先粘贴 Base64 字符串或 Data URL'
    return
  }

  decoding.value = true
  let candidateUrl = ''
  try {
    const blob = dataUrlToBlob(raw)
    candidateUrl = URL.createObjectURL(blob)
    const dims = await probeImageDimensions(candidateUrl)
    if (isUnmounted) {
      URL.revokeObjectURL(candidateUrl)
      candidateUrl = ''
      return
    }
    decodedBlob.value = blob
    decodedUrl.value = candidateUrl
    decodedWidth.value = dims.width
    decodedHeight.value = dims.height
    candidateUrl = ''
  } catch (err) {
    if (candidateUrl) {
      URL.revokeObjectURL(candidateUrl)
    }
    decodeError.value = err instanceof Error ? err.message : '无法解析输入的 Base64 数据'
  } finally {
    decoding.value = false
  }
}

function handlePasteBase64(): void {
  void nextTick(() => {
    void handleParseBase64()
  })
}

function handleClearDecode(): void {
  decodeInput.value = ''
  decodeError.value = ''
  clearDecodeResult()
}

function handleDownloadDecoded(): void {
  if (!decodedBlob.value) return
  const ext = extFromMime(decodedBlob.value.type)
  const filename = `image.${ext}`
  downloadBlob(decodedBlob.value, filename)
  ElMessage.success(`已保存 ${filename}（${formatBytes(decodedBlob.value.size)}）`)
}

onUnmounted(() => {
  isUnmounted = true
  revokeDecodedUrl()
  decodedBlob.value = null
})
</script>

<template>
  <div class="tool-page base64-page">
    <div class="page-top">
      <div class="tool-page-header">
        <h1 class="tool-page-title">{{ tool?.name ?? 'Base64 转换' }}</h1>
        <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
      </div>

      <el-button
        v-if="activeTab === 'encode' && encodeCanvas"
        :icon="RefreshLeft"
        @click="handleResetEncode"
      >
        重新选择图片
      </el-button>
    </div>

    <el-tabs v-model="activeTab" class="base64-tabs">
      <el-tab-pane label="图片转 Base64" name="encode">
        <div class="tab-stack">
          <ImageDropzone
            v-if="activeTab === 'encode' && !encodeCanvas && !encodeLoading"
            @files="handleEncodeFiles"
          />

          <el-card v-if="encodeLoading" shadow="never" class="loading-card">
            <div class="loading-text">正在读取并编码图片，请稍候…</div>
          </el-card>

          <template v-if="encodeCanvas && encodeInfo && !encodeLoading">
            <el-alert
              v-if="isLargeFile"
              type="warning"
              show-icon
              :closable="false"
              title="图片大于 2 MB，Base64 编码后体积会增大约 33%，不建议直接内嵌到网页或样式中。"
            />

            <el-card shadow="never">
              <el-descriptions :column="isMobile ? 1 : 4" size="small" border>
                <el-descriptions-item label="文件名">
                  <span class="file-name">{{ encodeInfo.name }}</span>
                </el-descriptions-item>
                <el-descriptions-item label="原始大小">
                  {{ formatBytes(encodeInfo.size) }}
                </el-descriptions-item>
                <el-descriptions-item label="Base64 长度">
                  {{ formattedOutput.length.toLocaleString() }} 字符
                </el-descriptions-item>
                <el-descriptions-item label="Base64 体积">
                  {{ formatBytes(outputByteSize) }}
                </el-descriptions-item>
              </el-descriptions>
            </el-card>

            <ImagePreview :canvas="encodeCanvas" />

            <el-card shadow="never">
              <div class="output-toolbar">
                <el-radio-group v-model="outputStyle">
                  <el-radio-button value="dataurl">Data URL</el-radio-button>
                  <el-radio-button value="raw">纯 Base64</el-radio-button>
                  <el-radio-button value="css">CSS</el-radio-button>
                  <el-radio-button value="html">HTML</el-radio-button>
                  <el-radio-button value="markdown">Markdown</el-radio-button>
                </el-radio-group>

                <el-button type="primary" :icon="CopyDocument" @click="handleCopyOutput">
                  复制
                </el-button>
              </div>

              <el-input
                type="textarea"
                :rows="8"
                readonly
                :model-value="formattedOutput"
                class="base64-textarea"
              />
            </el-card>
          </template>
        </div>
      </el-tab-pane>

      <el-tab-pane label="Base64 转图片" name="decode">
        <div class="tab-stack">
          <el-card shadow="never">
            <div class="decode-input-block">
              <el-input
                v-model="decodeInput"
                type="textarea"
                :rows="6"
                placeholder="粘贴完整的 Data URL（data:image/png;base64,...）或纯 Base64 字符串，粘贴后自动解析"
                class="base64-textarea"
                @paste="handlePasteBase64"
              />

              <div class="decode-actions">
                <el-button type="primary" :loading="decoding" @click="handleParseBase64">
                  解析
                </el-button>
                <el-button :disabled="!decodeInput && !decodedBlob" @click="handleClearDecode">
                  清空
                </el-button>
              </div>
            </div>
          </el-card>

          <el-alert
            v-if="decodeError"
            type="error"
            show-icon
            :closable="false"
            :title="decodeError"
          />

          <template v-if="decodedBlob && decodedUrl">
            <el-card shadow="never">
              <div class="decoded-header">
                <el-descriptions :column="isMobile ? 1 : 3" size="small" border class="decoded-desc">
                  <el-descriptions-item label="识别 MIME">
                    {{ decodedBlob.type }}
                  </el-descriptions-item>
                  <el-descriptions-item label="图片尺寸">
                    {{ decodedWidth }} × {{ decodedHeight }} px
                  </el-descriptions-item>
                  <el-descriptions-item label="文件大小">
                    {{ formatBytes(decodedBlob.size) }}
                  </el-descriptions-item>
                </el-descriptions>

                <el-button type="primary" :icon="Download" @click="handleDownloadDecoded">
                  下载
                </el-button>
              </div>
            </el-card>

            <ImagePreview :src="decodedUrl" />
          </template>
        </div>
      </el-tab-pane>
    </el-tabs>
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

.tab-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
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

.output-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 12px;
}

.base64-textarea :deep(textarea) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}

.decode-input-block {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.decode-actions {
  display: flex;
  gap: 10px;
}

.decoded-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
}

.decoded-desc {
  flex: 1;
  min-width: 280px;
}

@media (max-width: 768px) {
  .decoded-header {
    flex-direction: column;
    align-items: stretch;
  }

  .decoded-desc {
    min-width: 0;
    width: 100%;
  }
}
</style>
