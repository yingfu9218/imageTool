import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import AutoImport from 'unplugin-auto-import/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import Components from 'unplugin-vue-components/vite'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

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
