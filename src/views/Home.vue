<script setup lang="ts">
import { computed } from 'vue'
import { toolGroups, tools } from '@/router'
import { toolIconMap } from '@/utils/icons'

const groupedTools = computed(() =>
  toolGroups.map((group) => ({
    group,
    items: tools.filter((item) => item.group === group),
  })),
)
</script>

<template>
  <div class="tool-page home-page">
    <section class="home-hero">
      <h1 class="home-title">图片工具箱</h1>
      <p class="home-subtitle">
        纯浏览器本地运行的在线图片处理工具，无需上传服务器，安全高效。
      </p>
    </section>

    <section
      v-for="section in groupedTools"
      :key="section.group"
      class="tool-group-section"
    >
      <h2 class="group-heading">{{ section.group }}</h2>
      <div class="tool-grid">
        <router-link
          v-for="tool in section.items"
          :key="tool.path"
          :to="tool.path"
          class="tool-card-link"
        >
          <el-card shadow="hover" class="tool-card">
            <div class="tool-card-inner">
              <div class="tool-icon-wrap">
                <el-icon :size="24">
                  <component :is="toolIconMap[tool.icon]" />
                </el-icon>
              </div>
              <div class="tool-meta">
                <h3 class="tool-name">{{ tool.name }}</h3>
                <p class="tool-desc">{{ tool.desc }}</p>
              </div>
            </div>
          </el-card>
        </router-link>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home-page {
  gap: 28px;
}

.home-hero {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.home-title {
  margin: 0;
  font-size: 26px;
  font-weight: 700;
  color: var(--el-text-color-primary);
}

.home-subtitle {
  margin: 0;
  font-size: 14px;
  color: var(--el-text-color-secondary);
}

.tool-group-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.group-heading {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.tool-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
  gap: 16px;
}

.tool-card-link {
  display: block;
}

.tool-card {
  height: 100%;
  transition: transform 0.15s ease, border-color 0.15s ease;
}

.tool-card:hover {
  transform: translateY(-2px);
  border-color: var(--el-color-primary-light-5);
}

.tool-card-inner {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.tool-icon-wrap {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background-color: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.tool-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tool-name {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.tool-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
</style>
