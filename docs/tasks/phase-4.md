# Phase 4 — Advanced tools: batch, remove-bg, color picker, EXIF, collage

Context: phases 1–3 are done. Read `src/router.ts`, `src/core/*`, `src/components/*` (esp. `CanvasBrush.vue`, `DownloadBar.vue`), and `src/views/Compress.vue` / `Watermark.vue` first and **reuse** existing core functions (`resize`, `fitSize`, `applyWatermark`, `applyAdjustments`, `encodeCanvas`, `compressToTarget`, `formatBytes`, `replaceExt`, `downloadBlob`, `getImageInfo`, `loadImage`). Follow the same page skeleton, Chinese UI, object-URL hygiene. Installed and allowed: `@imgly/background-removal` (types at `dist/src/index.d.ts`), `exifr`, `jszip` — do not add any other dependency. Only work inside this repository; do not install packages, do not touch git, do not access the network.

## 1. Batch.vue (批量处理)
- Multi-file dropzone; file list table (thumbnail via `loadImage` → small canvas → dataURL so HEIC/TIFF thumbs work, name, size, dims, status, result size, remove button). 清空 button.
- Pipeline builder: ordered, individually toggleable steps (`el-switch` + collapsible settings), fixed order 缩放 → 旋转 → 滤镜 → 水印 → 输出:
  - 缩放: by max width/height (keepRatio) or percent, reusing `fitSize` + `resize`; "仅缩小不放大" checkbox.
  - 旋转: 90/180/270 + flip H/V (`rotate`, `flip`).
  - 滤镜: preset select from `PRESETS` (`applyAdjustments`).
  - 水印: text watermark only (text, colour, opacity, size % of width, position grid or tile) via `applyWatermark`.
  - 输出: format (保持原格式 / JPG / PNG / WebP / AVIF), quality or target-size mode (`compressToTarget`), filename template input default `{name}`, supporting `{name}` `{index}` `{w}` `{h}` `{ext}`; preview of the first file's resulting name.
- Put the pipeline logic in `src/core/batch.ts`: `interface BatchPipeline {...}`, `runPipeline(canvas, pipeline) → canvas`, `renderFilename(template, vars) → string` (sanitise `/\\:*?"<>|`, dedupe collisions by appending `(1)`, `(2)` — implement `uniqueName(name, used: Set<string>)`). **Unit test** `renderFilename` + `uniqueName`.
- 开始处理: sequential, `await` a macrotask between files, progress bar (`el-progress`) + per-row status; 取消 button stops after the current file. Results kept as Blobs; 下载全部 (zip via dynamic `jszip`, name `images_batch.zip`) and per-row download. Release decoded canvases after each file (don't keep all full-res canvases in memory).

## 2. RemoveBg.vue (智能抠图)
- `src/core/removeBg.ts`: `removeBackground(input: Blob, opts: { model: 'isnet_quint8' | 'isnet_fp16'; onProgress?: (ratio: number, label: string) => void }) → Promise<HTMLCanvasElement>` using dynamic `import('@imgly/background-removal')`, output `{ format: 'image/png', type: 'foreground' }`; aggregate the per-key download progress (`progress(key, current, total)`) into one ratio; label in Chinese ("下载模型…", "推理中…"). Use `device: 'gpu'` when `'gpu' in navigator`, otherwise cpu; on gpu failure retry on cpu once. Also export `compositeBackground(fg, bg: { type: 'transparent' } | { type: 'color'; color: string } | { type: 'image'; image: HTMLCanvasElement }) → canvas` (image bg = cover-fit).
- View: dropzone → model radio 快速（约 40MB）/ 精细（约 80MB）→ 开始抠图 with progress bar. Alert: "首次使用需从 IMG.LY CDN 下载模型文件（之后浏览器会缓存），图片本身不会上传。" Result: background options 透明 / 纯色 (picker + swatches: 白、红、蓝 — ID-photo colours `#ffffff`, `#d9001b`, `#438edb`) / 自定义图片; **touch-up** with `CanvasBrush` in two modes 保留 (restore pixels from original) / 擦除 (make transparent) and a 应用修边 button. Store the alpha result separately from the composited output so background changes are non-destructive. Before/after compare. DownloadBar default PNG.

## 3. ColorPicker.vue (取色器)
- Image shown fit-to-container on a canvas; hovering shows a **magnifier loupe** (e.g. 11×11 pixels zoomed ×10, pixelated, crosshair) following the cursor, plus live colour readout. Click to pick → adds to a "已取颜色" history list (max 20, dedupe), each with swatch and copyable HEX / RGB / HSL (click to copy, ElMessage). Pointer + touch support.
- "屏幕取色" button using the `EyeDropper` API when `'EyeDropper' in window` (feature-detect; hide otherwise).
- **主色调** panel: extract 6 dominant colours via median-cut on a downsampled copy (max 200 px), show swatches with percentage.
- `src/core/color.ts`: `rgbToHex`, `hexToRgb`, `rgbToHsl`, `formatColor(rgb, 'hex'|'rgb'|'hsl')`, `medianCut(pixels: Uint8ClampedArray, count) → { r,g,b, ratio }[]` (skip alpha < 128). **Unit test** conversions and medianCut on a two-colour fixture.

## 4. Exif.vue (EXIF 信息)
- `src/core/exif.ts`: `readExif(file) → Promise<ExifSummary | null>` using dynamic `import('exifr')` with `{ tiff: true, exif: true, gps: true, ifd0: true, xmp: false, icc: false }`; `ExifSummary` groups: 基本 (make, model, lens, software), 拍摄参数 (exposure time as `1/250s`, f-number `f/2.8`, ISO, focal length `50mm`, flash, white balance), 时间 (DateTimeOriginal formatted `YYYY-MM-DD HH:mm:ss`), 图像 (width, height, orientation text, colour space), GPS (lat, lon decimal 6 places, altitude). Also keep `raw: Record<string, unknown>` for a "全部字段" collapsible table (stringify values safely: Dates, arrays, typed arrays → hex preview truncated). Export pure formatters `formatExposure`, `formatFNumber` and **unit test** them.
- View: dropzone → `el-descriptions` per group; GPS shows coordinates + links "在 OpenStreetMap 中查看" (`https://www.openstreetmap.org/?mlat=..&mlon=..#map=16/..`) and "在高德地图中查看" (`https://uri.amap.com/marker?position=lon,lat`) opened in new tab with `rel="noopener noreferrer"` — only when user clicks. Warning alert when GPS exists: "此照片包含拍摄位置，分享前建议清除". Button **清除元数据并下载**: re-encode via canvas (same format as source when jpeg/png/webp, else jpeg, quality 0.95) → `downloadBlob` with `_clean` suffix; show size. "No EXIF" empty state.

## 5. Collage.vue (拼图)
- Multi-image upload (2–9), thumbnails reorderable via drag (HTML5 drag & drop on the list) and removable.
- Layout radio: 横向拼接 / 纵向拼接 / 网格 (columns select 2–4, auto rows) / 模板 (2 左右, 3 左一右二, 4 田字, 9 九宫格).
- Options: 间距 (0–50 px), 外边距, 背景色, 圆角 (0–50 px applies to each cell), 统一尺寸 (横向: match heights; 纵向: match widths; grid/templates: cover-fit each image into equal cells of size chosen by 单元格宽度 input, default 600).
- `src/core/collage.ts`: `computeLayout(images: {w,h}[], opts) → { width, height, cells: { x, y, w, h, index }[] }` — pure; **unit test** horizontal, vertical, grid. `renderCollage(canvases, layout, opts) → canvas` with cover-fit + rounded clip. Cap output at 16384 px per side (scale down uniformly if exceeded, warn).
- Live preview (downscaled) + DownloadBar full-res.

## Acceptance criteria
- `npm run typecheck`, `npm test`, `npm run build` all pass.
- `@imgly/background-removal`, `exifr`, `jszip` only in lazily loaded chunks (not entry). onnxruntime wasm must not be copied into the main bundle path unexpectedly; it is loaded from the imgly CDN at runtime.
- New unit tests: renderFilename, uniqueName, colour conversions, medianCut, formatExposure, formatFNumber, computeLayout.
- No `any`, `<script setup lang="ts">`, all object URLs revoked, listeners/observers removed on unmount. Don't write README/docs.

Finish with a short summary of files changed and anything incomplete.
