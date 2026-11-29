<script setup lang="ts">
import { computed } from 'vue'
import { getToolByPath } from '@/router'

const props = defineProps<{
  path: string
}>()

const tool = computed(() => getToolByPath(props.path))
</script>

<template>
  <div class="tool-page">
    <div class="tool-page-header">
      <h1 class="tool-page-title">{{ tool?.name ?? '工具' }}</h1>
      <p v-if="tool?.desc" class="tool-page-desc">{{ tool.desc }}</p>
    </div>

    <el-card shadow="never">
      <el-empty description="即将上线" />
    </el-card>
  </div>
</template>
