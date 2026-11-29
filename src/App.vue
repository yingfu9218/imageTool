<script setup lang="ts">
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import ToolLayout from '@/layouts/ToolLayout.vue'
</script>

<template>
  <el-config-provider :locale="zhCn">
    <ToolLayout />
  </el-config-provider>
</template>
