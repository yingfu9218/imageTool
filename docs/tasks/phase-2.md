# Phase 2 — Basic tools: resize, crop, rotate/flip, compress, base64

Context: phase 1 is done (read `src/router.ts`, `src/core/*`, `src/components/*`, `src/views/Convert.vue` first and follow the same patterns, naming and styling). Do not add dependencies. UI text in Simplified Chinese. Replace the placeholder views listed below with fully working tools. Every tool page uses the same skeleton as Convert.vue: header from `getToolByPath`, `ImageDropzone` when empty, "重新选择图片" button, `ImagePreview`, `DownloadBar` (default format = source format when it is jpeg/png/webp/avif, else png). Use `getImageInfo` for file info.

## Core additions (`src/core/transform.ts`, pure canvas functions, each returns a NEW canvas)
- `resize(src, width, height, opts?: { smoothing?: 'high' | 'pixelated' })` — when shrinking by more than 2×, halve repeatedly (step-down) before the final draw, `imageSmoothingQuality = 'high'`. `'pixelated'` disables smoothing.
- `fitSize(srcW, srcH, opts: { width?: number; height?: number; percent?: number; keepRatio: boolean }) → { width, height }` — pure math, rounded, min 1. **Unit test this.**
- `rotate(src, degrees)` — any angle; canvas expands to the rotated bounding box; transparent fill. Fast path for multiples of 90.
- `flip(src, horizontal: boolean, vertical: boolean)`.
- `crop(src, rect: { x, y, width, height }, opts?: { circle?: boolean })` — circle clips to an ellipse inscribed in rect (transparent outside).
- `rotatedBounds(w, h, degrees) → { width, height }` — pure math. **Unit test this.**

## Core additions (`src/core/compress.ts`)
- `compressToTarget(canvas, format: 'jpeg' | 'webp' | 'avif', targetBytes, opts?: { minQ?: number; maxQ?: number; maxIter?: number }) → Promise<{ blob, quality }>` — binary search over quality using `encodeCanvas`; returns the highest quality whose size ≤ target (or minQ result if impossible, flagged `reachedTarget: false`). Make the search loop generic: `binarySearchQuality(encodeFn: (q) => Promise<number /*size*/>, target, opts)` and **unit test it** with a fake encodeFn.

## Core additions (`src/core/base64.ts`)
- `blobToDataUrl(blob) → Promise<string>`.
- `dataUrlToBlob(input: string) → Blob` — accepts a full data URL OR a bare base64 string (strip whitespace/newlines). For bare base64, sniff MIME from magic bytes: PNG `89 50 4E 47`, JPEG `FF D8 FF`, GIF `GIF8`, WebP `RIFF....WEBP`, AVIF `....ftypavif`, BMP `BM`, SVG (decoded text starts with `<svg` or `<?xml`); fallback `application/octet-stream`. Throw a Chinese error for invalid base64.
- `sniffMime(bytes: Uint8Array) → string`.
- `formatBase64(dataUrl, style: 'dataurl' | 'raw' | 'css' | 'html' | 'markdown') → string` (css = `background-image: url("...");`, html = `<img src="..." alt="" />`, markdown = `![](...)`).
- **Unit test** sniffMime, dataUrlToBlob (round-trip a tiny PNG header), formatBase64.

## Views
1. **Resize.vue (缩放)** — mode radio: 按像素 / 按百分比. Width & height `el-input-number`; 锁定宽高比 toggle (default on, link icon between inputs); percent slider 1–400. Presets buttons: 50%, 1920 宽, 1280 宽, 800 宽. "缩小时保留像素风格" checkbox → `smoothing: 'pixelated'`. Live result shown in `ImagePreview` (debounce 200 ms), display `原 W×H → 新 W×H`. Warn (ElMessage.warning) if result > 16384 px on a side, and clamp.
2. **Crop.vue (裁剪)** — use `cropperjs` v1 (`import Cropper from 'cropperjs'; import 'cropperjs/dist/cropper.css'`) on an `<img>` of the source (object URL; revoke on unmount). Aspect presets: 自由, 1:1, 4:3, 3:4, 16:9, 9:16, 一寸证件照 (295×413 → 295/413), 二寸 (413×579). Numeric inputs X/Y/宽/高 two-way synced with cropper (`crop` event / `setData`). Circle toggle (CSS round mask on the crop box + `crop(..., {circle: true})`; force PNG default when circle). Buttons: 重置, 应用裁剪 → result canvas shown in preview + DownloadBar. Use cropper `getData(true)` and our own `crop()` on the full-res source canvas (do not use `getCroppedCanvas`). Destroy cropper on unmount.
3. **Rotate.vue (旋转翻转)** — buttons: 左转 90°, 右转 90°, 水平翻转, 垂直翻转, 重置; slider −180…180 for any angle (step 1, plus input). Keep state `{ angle, flipH, flipV }` and derive the result from the source each time (flip first then rotate). Show the result in preview. Note under slider: "非 90° 倍数旋转会扩展画布，空白区域为透明（JPG 导出时以背景色填充）".
4. **Compress.vue (压缩)** — supports **multiple files** (dropzone `multiple`). Controls: 输出格式 (JPG/WebP/AVIF/PNG), mode radio 按质量 (slider) / 按目标大小 (input KB). Optional 最大宽度 (resize before compress, 0 = 不限). Table of files: 缩略图, 文件名, 原大小, 压缩后, 压缩率 (green if smaller, red if larger), status, 单张下载. Buttons: 开始压缩, 全部下载 (zip via `jszip` dynamic import + `downloadBlob`, filename `compressed.zip`). Clicking a row shows a before/after `ImagePreview` with `compare`. PNG mode: lossless oxipng via existing `encodeCanvas({format:'png'})`. Process files sequentially and update status per row so UI stays responsive (await between files). This page does NOT use DownloadBar.
5. **Base64.vue (Base64 转换)** — `el-tabs`: 图片转 Base64 / Base64 转图片.
   - Tab 1: dropzone → shows preview, original size, base64 length & size (`formatBytes`), a style radio (Data URL / 纯 Base64 / CSS / HTML / Markdown), readonly `el-input type=textarea` (rows 8) with output, 复制 button (`navigator.clipboard.writeText`). Warn when file > 2 MB that base64 is ~33% larger and not recommended for embedding.
   - Tab 2: textarea to paste base64 or data URL, 解析 button (and auto-parse on paste), shows detected MIME, dimensions, preview, and a 下载 button saving the decoded blob with the right extension (no re-encode). Clear Chinese error for invalid input.

## Acceptance criteria
- `npm run typecheck`, `npm test`, `npm run build` all pass (run them yourself and fix errors).
- New unit tests: fitSize, rotatedBounds, binarySearchQuality, sniffMime, dataUrlToBlob, formatBase64.
- cropperjs CSS/JS only in the Crop chunk; jszip only loaded when downloading zip.
- No memory leaks: revoke every object URL you create; destroy cropper on unmount.
- `<script setup lang="ts">`, no `any`. Don't write README/docs. Shell commands allowed: ls, cat, find, grep, npm run typecheck, npm test, npm run build. Don't try other commands; if something needs one, mention it in your final summary.

Finish with a short summary of files changed and anything incomplete.
