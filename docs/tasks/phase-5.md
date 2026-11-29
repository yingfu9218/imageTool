# Phase 5 — Polish: worker encoding, CSS size, shared loader, mobile, deploy

Context: all 15 tools exist (phases 1–4). This phase is cross-cutting polish. Read the whole `src/` tree first. Do not add dependencies (`comlink` is already installed). Only work inside this repository; do not install packages, do not touch git, do not access the network. Keep every existing feature working.

## 1. Encode in a Web Worker
- `src/workers/encode.worker.ts`: expose via `comlink` `encode(imageData: ImageData, opts: EncodeOptions): Promise<ArrayBuffer>` running the jsquash encoders (jpeg/webp/avif/png+oxipng) — move the jsquash logic out of `src/core/encode.ts` into a shared `src/core/jsquash.ts` used by the worker. Also expose `isSupported(format)`.
- `src/core/encode.ts` `encodeCanvas` keeps the same signature/behaviour (flatten for jpeg, `toBlob` fallback with MIME check), but sends `ImageData` to a **lazily created singleton** worker (`new Worker(new URL('../workers/encode.worker.ts', import.meta.url), { type: 'module' })`), transferring the pixel buffer (copy first — the caller's canvas must stay intact). If Worker creation fails or the worker throws, fall back to in-thread jsquash, then to `toBlob`.
- Make sure the existing unit tests still pass (they test pure helpers only; mock nothing new).

## 2. Element Plus CSS bloat
- `src/main.ts` imports the full `element-plus/dist/index.css` (~368 kB) although `ElementPlusResolver` already injects per-component styles. Remove the full import; keep `element-plus/theme-chalk/dark/css-vars.css` and also import `element-plus/theme-chalk/base.css`.
- Components used imperatively (`ElMessage`, `ElMessageBox`, `ElNotification`, `ElLoading`, `v-loading`) imported explicitly from `'element-plus'` won't get their styles automatically → import their CSS in `main.ts` (`element-plus/theme-chalk/el-message.css`, etc. — only those actually used; grep for them).
- Verify with `npm run build` that the entry CSS shrinks substantially.

## 3. Shared image loading composable
- `src/composables/useImageLoader.ts`: wraps `loadImage` + `getImageInfo` + loading/error state + `ElMessage.error`. Warns (`ElMessage.warning`, once per file) when the image is > 20 megapixels: "图片较大（xx MP），处理可能较慢". Refactor single-image tool views to use it where it reduces duplication (don't rewrite logic beyond that).
- `src/core/thumbnail.ts`: `makeThumbnail(file | canvas, maxSize = 160) → Promise<string /* dataURL */>` using `loadImage` + `resize` so HEIC/TIFF work. Use it in **Compress.vue** (currently uses `URL.createObjectURL(file)` which breaks for HEIC/TIFF), Batch.vue and Collage.vue if they have their own copy — dedupe into this helper.

## 4. Mobile & accessibility pass
- At ≤ 768 px: tool pages must not overflow horizontally; `DownloadBar` stacks vertically; `el-descriptions` uses `:column="1"`; slider rows wrap; CanvasBrush / cropper fit the width. Use a small `useIsMobile()` composable (matchMedia, cleaned up on unmount) rather than duplicating media logic in TS; prefer CSS media queries where possible.
- All icon-only buttons get `aria-label` / `title`. The dropzone keeps keyboard access.

## 5. Static deploy
- `vite.config.ts`: `base: './'` so `dist/` works from any sub-path (router already uses hash history).
- Add `public/_headers` is NOT needed; instead write a concise Chinese `README.md`: 功能列表, 本地开发 (`npm install`, `npm run dev`), 测试/构建命令, 部署（`dist/` 静态文件，可放 Nginx / OSS / GitHub Pages）, 说明: 图片全程本地处理; 抠图模型首次从 IMG.LY CDN 下载; **许可证提示**: `@imgly/background-removal` 为 AGPL-3.0，闭源商用需替换或购买商业授权; 去水印仅用于有版权或授权的图片.

## 6. Small fixes
- `src/core/encode.ts` `isFormatSupported` should use the worker path too and be used by DownloadBar to show "（当前浏览器不支持）" disabled options — only if encoding would fail even with jsquash (i.e. normally all are supported; this is defensive).
- Ensure every view's `onUnmounted` releases large canvases references (set shallowRefs to null) so navigation between tools frees memory.

## Acceptance criteria
- `npm run typecheck`, `npm test`, `npm run build` all pass.
- Entry CSS (`index-*.css`) is much smaller than 368 kB; jsquash encoders are referenced from the worker chunk.
- No `any`, `<script setup lang="ts">`. Don't break existing behaviour.

Finish with a short summary of files changed, measured entry CSS/JS sizes before → after, and anything incomplete.
