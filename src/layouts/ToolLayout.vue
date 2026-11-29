<script setup lang="ts">
import { HomeFilled, Menu, Moon, Sunny } from '@element-plus/icons-vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toolGroups, tools } from '@/router'
import { toolIconMap } from '@/utils/icons'

const THEME_STORAGE_KEY = 'imagetool-theme'
const MOBILE_BREAKPOINT = 768

const route = useRoute()
const router = useRouter()

const isMobile = ref(false)
const drawerOpen = ref(false)
const isDark = ref(false)

const groupedTools = computed(() =>
  toolGroups.map((group) => ({
    group,
    items: tools.filter((item) => item.group === group),
  })),
)

const activePath = computed(() => route.path)

function readInitialDark(): boolean {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (saved === 'dark') return true
    if (saved === 'light') return false
  } catch {
    // Ignore storage access errors (e.g., private browsing)
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}

function applyDarkClass(dark: boolean): void {
  document.documentElement.classList.toggle('dark', dark)
}

function toggleDark(): void {
  isDark.value = !isDark.value
  applyDarkClass(isDark.value)
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, isDark.value ? 'dark' : 'light')
  } catch {
    // Ignore storage write errors
  }
}

function handleSelect(index: string): void {
  if (index !== route.path) {
    void router.push(index)
  }
  drawerOpen.value = false
}

function updateViewport(): void {
  isMobile.value = window.innerWidth < MOBILE_BREAKPOINT
  if (!isMobile.value) {
    drawerOpen.value = false
  }
}

watch(
  () => route.path,
  () => {
    drawerOpen.value = false
  },
)

onMounted(() => {
  isDark.value = readInitialDark()
  applyDarkClass(isDark.value)
  updateViewport()
  window.addEventListener('resize', updateViewport)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateViewport)
})
</script>

<template>
  <div class="tool-layout">
    <header class="layout-header">
      <div class="header-left">
        <el-button
          v-if="isMobile"
          class="menu-trigger"
          text
          circle
          aria-label="打开导航菜单"
          @click="drawerOpen = true"
        >
          <el-icon :size="20">
            <Menu />
          </el-icon>
        </el-button>
        <router-link to="/" class="brand-title">图片工具箱</router-link>
        <el-tag class="privacy-badge" type="success" effect="light" round size="small">
          🔒 本地处理，图片不会上传
        </el-tag>
      </div>

      <div class="header-right">
        <el-button
          text
          circle
          :title="isDark ? '切换为浅色模式' : '切换为深色模式'"
          :aria-label="isDark ? '切换为浅色模式' : '切换为深色模式'"
          @click="toggleDark"
        >
          <el-icon :size="18">
            <Sunny v-if="isDark" />
            <Moon v-else />
          </el-icon>
        </el-button>
      </div>
    </header>

    <div class="layout-body">
      <aside v-if="!isMobile" class="layout-sidebar">
        <el-menu
          :default-active="activePath"
          class="nav-menu"
          @select="handleSelect"
        >
          <el-menu-item index="/">
            <el-icon><HomeFilled /></el-icon>
            <span>全部工具</span>
          </el-menu-item>

          <el-menu-item-group
            v-for="section in groupedTools"
            :key="section.group"
            :title="section.group"
          >
            <el-menu-item
              v-for="tool in section.items"
              :key="tool.path"
              :index="tool.path"
            >
              <el-icon>
                <component :is="toolIconMap[tool.icon]" />
              </el-icon>
              <span>{{ tool.name }}</span>
            </el-menu-item>
          </el-menu-item-group>
        </el-menu>
      </aside>

      <el-drawer
        v-model="drawerOpen"
        direction="ltr"
        size="248px"
        title="图片工具箱"
        :with-header="true"
        class="nav-drawer"
      >
        <el-menu
          :default-active="activePath"
          class="nav-menu"
          @select="handleSelect"
        >
          <el-menu-item index="/">
            <el-icon><HomeFilled /></el-icon>
            <span>全部工具</span>
          </el-menu-item>

          <el-menu-item-group
            v-for="section in groupedTools"
            :key="section.group"
            :title="section.group"
          >
            <el-menu-item
              v-for="tool in section.items"
              :key="tool.path"
              :index="tool.path"
            >
              <el-icon>
                <component :is="toolIconMap[tool.icon]" />
              </el-icon>
              <span>{{ tool.name }}</span>
            </el-menu-item>
          </el-menu-item-group>
        </el-menu>
      </el-drawer>

      <main class="layout-main">
        <router-view />
      </main>
    </div>
  </div>
</template>

<style scoped>
.tool-layout {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 100vh;
  background-color: var(--el-bg-color-page);
}

.layout-header {
  height: var(--app-header-height);
  padding: 0 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background-color: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-light);
  position: sticky;
  top: 0;
  z-index: 20;
  flex-shrink: 0;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.brand-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}

.privacy-badge {
  flex-shrink: 0;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.layout-body {
  display: flex;
  flex: 1;
  min-height: 0;
}

.layout-sidebar {
  width: var(--app-sidebar-width);
  flex-shrink: 0;
  background-color: var(--el-bg-color);
  border-right: 1px solid var(--el-border-color-light);
  overflow-y: auto;
}

.nav-menu {
  border-right: none;
}

.layout-main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 24px;
}

@media (max-width: 767px) {
  .layout-header {
    padding: 0 12px;
  }

  .privacy-badge {
    font-size: 11px;
    padding: 0 6px;
  }

  .layout-main {
    padding: 16px;
  }
}
</style>
