# Phase 1 — Scaffold, layout, shared components, core image I/O

You are implementing phase 1 of "图片工具箱", a browser-only image toolbox (Vue 3 + Vite + TypeScript). The project is already scaffolded with `npm create vite` (vue-ts) and ALL dependencies are installed — do not add or remove dependencies, do not run `npm install`. All UI text is in **Simplified Chinese**. All image processing runs locally in the browser (never upload anything).

Installed libs you should use: vue-router, pinia, element-plus, @element-plus/icons-vue, unplugin-vue-components + unplugin-auto-import (Element Plus on-demand import), @jsquash/jpeg, @jsquash/webp, @jsquash/avif, @jsquash/png, @jsquash/oxipng, heic2any, utif, file-saver, vitest, jsdom.

## Tasks

### 1. Config
- `vite.config.ts`: add AutoImport + Components with `ElementPlusResolver`; add `@` alias → `src`; `optimizeDeps.exclude` for all `@jsquash/*` packages (they ship wasm); `worker.format: 'es'`; vitest config `test: { environment: 'jsdom', include: ['src/**/*.test.ts'] }`.
- tsconfig: `@/*` path alias; include generated `auto-imports.d.ts` / `components.d.ts`.
- package.json scripts: add `"test": "vitest run"`, `"typecheck": "vue-tsc -b --noEmit"` (keep existing).
- Remove the Vite template demo (HelloWorld.vue, demo assets, demo styles).

### 2. App shell
- `src/main.ts`: create app with pinia, router, Element Plus CSS (`element-plus/dist/index.css` and `element-plus/theme-chalk/dark/css-vars.css`).
- `src/router.ts`: hash history. Routes: `/` → Home, plus one route per tool below (lazy `() => import(...)`). Export a `tools` array that is the single source of truth: `{ path, name (中文), desc (中文一句话), icon (Element Plus icon component name), group: '基础' | '编辑' | '高级' }`.
  Tools (path → name): resize 缩放, crop 裁剪, rotate 旋转翻转, compress 压缩, convert 格式转换, base64 Base64 转换, watermark 加水印, remove-watermark 去水印, filters 滤镜调色, mosaic 马赛克打码, batch 批量处理, remove-bg 智能抠图, color-picker 取色器, exif EXIF 信息, collage 拼图.
- `src/layouts/ToolLayout.vue`: left sidebar nav grouped by `group` (collapsible to a drawer under 768px), top bar with title "图片工具箱", a "🔒 本地处理，图片不会上传" badge, and a dark-mode toggle (toggle `dark` class on `<html>`, persist in localStorage wrapped in try/catch, default follows `prefers-color-scheme`). Main area renders `<router-view>`.
- `src/views/Home.vue`: card grid of all tools grouped, each card links to the tool.
- For every tool except Home create `src/views/<PascalName>.vue` as a placeholder: page title + desc from `tools` and an `el-empty` "即将上线". (Later phases replace these.)

### 3. Core (framework-free, `src/core/`)
- `types.ts`: `export type OutputFormat = 'jpeg' | 'png' | 'webp' | 'avif'`; `export interface EncodeOptions { format: OutputFormat; quality?: number /*0-1*/; background?: string /* fill for transparent→jpeg */ }`.
- `load.ts`:
  - `loadImage(src: File | Blob | string): Promise<HTMLCanvasElement>` — string may be a URL or data URL. Detect HEIC/HEIF (by MIME or extension or `ftypheic`/`ftypmif1` magic bytes) → convert via **dynamic** `import('heic2any')` to PNG blob first. Detect TIFF (MIME/extension or `II*\0`/`MM\0*` magic) → decode via dynamic `import('utif')` into ImageData. Everything else → `createImageBitmap` (fallback to `<img>` for SVG). Returns a canvas with the decoded pixels at natural size.
  - `getImageInfo(file: File)` → `{ name, size, type, width, height }`.
- `canvas.ts`: `createCanvas(w, h)`, `cloneCanvas(c)`, `canvasToImageData(c)`, `imageDataToCanvas(d)`.
- `encode.ts`: `encodeCanvas(canvas, opts: EncodeOptions): Promise<Blob>`.
  - jpeg → `@jsquash/jpeg` (mozjpeg, quality 0-100); if `background` given or always for jpeg, first flatten onto that color (default `#ffffff`).
  - webp → `@jsquash/webp`; avif → `@jsquash/avif`; png → `@jsquash/png` encode then optionally `@jsquash/oxipng` optimise when `quality === undefined` (lossless). All jsquash modules imported **dynamically** so they're code-split.
  - If a jsquash encoder throws, fall back to `canvas.toBlob(mime, quality)`.
  - `mimeOf(format)`, `extOf(format)` helpers.
- `download.ts`: `downloadBlob(blob, filename)` (file-saver), `copyImageToClipboard(blob)` (ClipboardItem with PNG; convert if needed), `formatBytes(n)` → "1.23 MB", `replaceExt(name, ext)`.
- `src/core/encode.test.ts` / `download.test.ts`: unit tests for `mimeOf`, `extOf`, `formatBytes`, `replaceExt` (pure functions only).

### 4. Shared components (`src/components/`)
- `ImageDropzone.vue`: props `multiple?: boolean`, `accept?: string` (default `image/*,.heic,.heif,.tif,.tiff`). Supports click-to-select, drag & drop (highlight on dragover), and paste (Ctrl/Cmd+V listener on window while mounted). Emits `files: File[]`. Shows hint text "拖拽、粘贴或点击上传图片".
- `DownloadBar.vue`: props `canvas: HTMLCanvasElement | null`, `filename: string`, `defaultFormat?: OutputFormat`, `showQuality?: boolean` (default true). UI: format select (JPG/PNG/WebP/AVIF), quality slider 1-100 (hidden for png), "下载" button and "复制到剪贴板" button; shows encoded size after encoding. Uses `encodeCanvas` + `downloadBlob`. Shows `ElMessage` on success/failure, loading state while encoding.
- `ImagePreview.vue`: props `canvas` (or `src` url). Fit-to-container display on a checkerboard background (for transparency), shows `宽 × 高`. Optional prop `compare?: HTMLCanvasElement` → renders a before/after slider (drag handle reveals original on the left).

### 5. Verify a vertical slice
Make `Convert.vue` (格式转换) fully functional as the proof that the pipeline works: dropzone → loadImage → ImagePreview → DownloadBar (format + quality, jpeg background color picker `el-color-picker` shown when target is jpeg). Show original file info (name, type, size, dimensions).

## Acceptance criteria (the reviewer will run these)
- `npm run typecheck` passes with zero errors.
- `npm test` passes.
- `npm run build` succeeds; jsquash / heic2any / utif end up in separate chunks (not in the main entry chunk).
- `npm run dev`: Home shows all 15 tools in 3 groups; nav works; dark mode toggles; converting a PNG to JPG/WebP/AVIF downloads a valid file.
- Code style: `<script setup lang="ts">`, Composition API, no `any` unless unavoidable, small focused files. Do not create a README or extra docs.

When finished, print a short summary of the files you created and anything you couldn't complete.
