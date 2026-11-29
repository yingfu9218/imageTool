import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import AutoImport from 'unplugin-auto-import/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import Components from 'unplugin-vue-components/vite'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** 列出 element-plus 全部组件样式入口，供开发时预构建（Vite 的 include 不支持通配符） */
function elementPlusStyleEntries(): string[] {
  const dir = fileURLToPath(new URL('./node_modules/element-plus/es/components', import.meta.url))
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => existsSync(`${dir}/${name}/style/css.mjs`))
    .map((name) => `element-plus/es/components/${name}/style/css`)
}

/**
 * `@imgly/background-removal` loads onnxruntime wasm/mjs from the IMG.LY CDN at
 * runtime via `ort.env.wasm.wasmPaths`. Prevent Vite from copying the 24 MB
 * fallback `ort-wasm-*.wasm` referenced inside `onnxruntime-web` into `dist/`.
 */
function ignoreOnnxruntimeWasmAsset(): Plugin {
  return {
    name: 'ignore-onnxruntime-wasm-asset',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('onnxruntime-web')) return null
      const replaced = code.replace(
        /new URL\((["'])(ort-wasm[^"']+\.wasm)\1\s*,\s*import\.meta\.url\)/g,
        'new URL(/* @vite-ignore */ ("") + "$2", import.meta.url)',
      )
      if (replaced === code) return null
      return { code: replaced, map: null }
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [
    ignoreOnnxruntimeWasmAsset(),
    vue(),
    AutoImport({
      resolvers: [ElementPlusResolver()],
    }),
    Components({
      resolvers: [ElementPlusResolver()],
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    // ElementPlusResolver 在编译时才注入组件样式导入，依赖扫描看不到；预先包含它们，
    // 避免开发时首次进入某个工具触发依赖重新预构建（504 Outdated Optimize Dep）
    include: ['element-plus/es', 'jszip', ...elementPlusStyleEntries()],
    exclude: [
      '@jsquash/jpeg',
      '@jsquash/webp',
      '@jsquash/avif',
      '@jsquash/png',
      '@jsquash/oxipng',
    ],
  },
  worker: {
    format: 'es',
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
})
