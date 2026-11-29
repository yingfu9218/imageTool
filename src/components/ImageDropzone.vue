<script setup lang="ts">
import { UploadFilled } from '@element-plus/icons-vue'
import { onMounted, onUnmounted, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    multiple?: boolean
    accept?: string
  }>(),
  {
    multiple: false,
    accept: 'image/*,.heic,.heif,.tif,.tiff',
  },
)

const emit = defineEmits<{
  files: [files: File[]]
}>()

const inputRef = ref<HTMLInputElement | null>(null)
const isDragging = ref(false)
let dragDepth = 0

function emitFiles(fileList: FileList | File[]): void {
  const arr = Array.from(fileList)
  if (arr.length === 0) return
  emit('files', props.multiple ? arr : [arr[0]!])
}

function openFileDialog(): void {
  inputRef.value?.click()
}

function handleFileChange(event: Event): void {
  const target = event.target as HTMLInputElement
  if (target.files && target.files.length > 0) {
    emitFiles(target.files)
  }
  target.value = ''
}

function handleDragEnter(event: DragEvent): void {
  event.preventDefault()
  dragDepth++
  isDragging.value = true
}

function handleDragOver(event: DragEvent): void {
  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy'
  }
  isDragging.value = true
}

function handleDragLeave(event: DragEvent): void {
  event.preventDefault()
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) {
    isDragging.value = false
  }
}

function handleDrop(event: DragEvent): void {
  event.preventDefault()
  dragDepth = 0
  isDragging.value = false
  const dropped = event.dataTransfer?.files
  if (dropped && dropped.length > 0) {
    emitFiles(dropped)
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
    return true
  }
  return (
    target.isContentEditable ||
    Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'))
  )
}

function handlePaste(event: ClipboardEvent): void {
  if (isEditableTarget(event.target)) return
  const clipboard = event.clipboardData
  if (!clipboard) return

  const pasted: File[] = []
  if (clipboard.items && clipboard.items.length > 0) {
    for (const item of Array.from(clipboard.items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile()
        if (file && (file.type.startsWith('image/') || /\.(heic|heif|tif|tiff)$/i.test(file.name))) {
          pasted.push(file)
        }
      }
    }
  } else if (clipboard.files && clipboard.files.length > 0) {
    for (const file of Array.from(clipboard.files)) {
      if (file.type.startsWith('image/') || /\.(heic|heif|tif|tiff)$/i.test(file.name)) {
        pasted.push(file)
      }
    }
  }

  if (pasted.length > 0) {
    event.preventDefault()
    emitFiles(pasted)
  }
}

onMounted(() => {
  window.addEventListener('paste', handlePaste)
})

onUnmounted(() => {
  window.removeEventListener('paste', handlePaste)
})
</script>

<template>
  <div
    class="image-dropzone"
    :class="{ 'is-dragging': isDragging }"
    role="button"
    tabindex="0"
    aria-label="上传图片，支持拖拽、粘贴或点击选择"
    @click="openFileDialog"
    @keydown.enter.prevent="openFileDialog"
    @keydown.space.prevent="openFileDialog"
    @dragenter="handleDragEnter"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
  >
    <input
      ref="inputRef"
      class="dropzone-input"
      type="file"
      :multiple="props.multiple"
      :accept="props.accept"
      @change="handleFileChange"
    />
    <el-icon class="dropzone-icon" :size="44">
      <UploadFilled />
    </el-icon>
    <p class="dropzone-title">拖拽、粘贴或点击上传图片</p>
    <p class="dropzone-hint">
      支持 JPG、PNG、WebP、AVIF、GIF、SVG、HEIC、TIFF 等格式，所有处理均在本地完成
    </p>
  </div>
</template>

<style scoped>
.image-dropzone {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 40px 24px;
  border: 2px dashed var(--el-border-color);
  border-radius: 12px;
  background-color: var(--el-bg-color);
  cursor: pointer;
  text-align: center;
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease;
}

.image-dropzone:hover,
.image-dropzone:focus-visible {
  border-color: var(--el-color-primary);
  outline: none;
}

.image-dropzone.is-dragging {
  border-color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}

.dropzone-input {
  display: none;
}

.dropzone-icon {
  color: var(--el-color-primary);
}

.dropzone-title {
  margin: 0;
  font-size: 16px;
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.dropzone-hint {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
