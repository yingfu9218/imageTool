# Phase 3 — Editing tools: watermark, filters, remove-watermark, mosaic

Context: phases 1–2 are done. Read `src/router.ts`, `src/core/*`, `src/components/*`, and `src/views/Resize.vue` / `Crop.vue` first and follow the same patterns (page skeleton, `getImageInfo`, `sourceFormatOf`, `DownloadBar`, `ImagePreview`, Chinese UI, object-URL hygiene). `@techstark/opencv-js` (v5) is already installed — do not add any other dependency. Only work inside this repository; do not install packages, do not touch git, do not access the network.

## 1. Shared component `src/components/CanvasBrush.vue`
A canvas-based mask painter reused by remove-watermark, mosaic and (later) background-removal touch-up.
- Props: `source: HTMLCanvasElement` (full-res image), `brushSize: number` (in **image** pixels), `mode: 'brush' | 'rect'`, `color?: string` (overlay colour, default `rgba(255, 0, 80, 0.45)`), `erase?: boolean`.
- Renders the image scaled to fit its container (keep aspect ratio, max height 70vh) with an overlay canvas on top. Pointer events (mouse + touch + pen via Pointer Events, `touch-action: none`) paint onto an **internal full-resolution mask canvas** (white = selected, transparent = not) — map pointer coordinates to image coordinates. Brush draws round strokes interpolated between pointer moves; rect mode drags a rectangle. Erase removes from mask.
- Shows a circular brush cursor preview following the pointer, sized to the on-screen brush.
- Exposes via `defineExpose`: `getMask(): HTMLCanvasElement` (full-res), `clear()`, `undo()` (stack of mask snapshots per stroke, max 20), `hasMask(): boolean`. Emits `change` after each stroke.
- Re-layout on container resize (`ResizeObserver`), clean up on unmount.

## 2. Core
- `src/core/watermark.ts`
  - `type WatermarkPosition = 'tl'|'tc'|'tr'|'ml'|'mc'|'mr'|'bl'|'bc'|'br'`
  - `interface TextWatermark { kind: 'text'; text: string; fontFamily: string; fontSize: number /* px at image scale */; color: string; bold: boolean; strokeColor?: string; strokeWidth?: number; shadow?: boolean }`
  - `interface ImageWatermark { kind: 'image'; image: HTMLCanvasElement; scale: number /* width as fraction of target width, 0.02–1 */ }`
  - `interface WatermarkLayout { opacity: number /*0-1*/; rotation: number /*deg*/; margin: number /*px*/; } & ({ mode: 'single'; position: WatermarkPosition; offsetX?: number; offsetY?: number } | { mode: 'free'; x: number; y: number /* centre, 0-1 relative */ } | { mode: 'tile'; gapX: number; gapY: number })`
  - `applyWatermark(src, mark: TextWatermark | ImageWatermark, layout) → HTMLCanvasElement` (new canvas). Multi-line text supported (`\n`). Tile mode covers the whole image even when rotated (iterate over an expanded grid).
  - `anchorPoint(imgW, imgH, markW, markH, position, margin) → {x, y}` — pure; **unit test**.
- `src/core/filters.ts`
  - `interface Adjustments { brightness: number; contrast: number; saturation: number; hue: number /*deg*/; blur: number /*px*/; grayscale: number; sepia: number; invert: number /* all %, 100 = neutral for b/c/s, 0 neutral for others */; sharpen: number /* 0-100 */; vignette: number /* 0-100 */ }`
  - `DEFAULT_ADJUSTMENTS`, `PRESETS: { name: string; values: Partial<Adjustments> }[]` with Chinese names: 原图, 黑白, 怀旧, 鲜艳, 冷调, 暖调, 胶片, 柔和, 高对比.
  - `toCssFilter(adj) → string` (for live preview via CSS `filter` on an `<img>`/canvas element; sharpen/vignette not in CSS).
  - `applyAdjustments(src, adj) → canvas`: use `ctx.filter = toCssFilter(adj)` when supported (`'filter' in ctx` and Safari check: draw a 1×1 test and verify it changed; otherwise apply brightness/contrast/saturation/grayscale/sepia/invert manually on ImageData). Then sharpen (3×3 unsharp convolution kernel scaled by amount) and vignette (radial gradient multiply) on pixels.
  - `convolve3x3(data: ImageData, kernel: number[]) → ImageData` — pure; **unit test** with identity kernel and a small known case.
- `src/core/inpaint.ts`
  - `loadOpenCv(): Promise<typeof cv>` — dynamic `import('@techstark/opencv-js')`, handle the three init shapes (Promise / ready module with `Mat` / `onRuntimeInitialized`) per the package README; cache the promise; reject with a Chinese error after 60 s timeout.
  - `inpaint(src: HTMLCanvasElement, mask: HTMLCanvasElement, opts: { radius: number; method: 'telea' | 'ns' }) → Promise<HTMLCanvasElement>`: `cv.imread` src → convert RGBA→RGB; mask → single-channel 8-bit (threshold alpha > 0 → 255), **dilate mask by 2 px**; `cv.inpaint`; convert back to RGBA keeping original alpha; `cv.imshow` to a new canvas. **Always `.delete()` every Mat in `finally`.** For images larger than 4 MP, crop to the mask's bounding box + padding (radius*4, min 32 px), inpaint that region, and paste it back — this keeps large photos fast.
  - `maskBoundingBox(maskImageData) → {x,y,width,height} | null` — pure; **unit test**.
- `src/core/mosaic.ts`
  - `pixelate(src, mask, blockSize) → canvas` — for each block intersecting the mask, fill with the block's average colour (only inside the masked pixels' blocks).
  - `blurRegion(src, mask, radius) → canvas` — blur whole image via `ctx.filter = blur()`, then composite through the mask (`destination-in`) over the original.
  - `averageBlock(data, x, y, w, h)` pure helper; **unit test**.

## 3. Views
1. **Watermark.vue (加水印)** — tabs 文字水印 / 图片水印. Text: textarea, font select (系统默认 sans-serif, 宋体 serif, 黑体, 楷体, monospace), size slider (relative to image: default 4% of width, shown in px), colour picker with alpha, bold, stroke toggle, shadow toggle. Image: upload a logo (ImageDropzone compact or el-upload) + scale slider. Layout: mode radio 九宫格 / 自由拖动 / 平铺; 3×3 position grid buttons; opacity, rotation (−90..90), margin, tile gaps. **Free mode:** user drags the watermark on the preview (pointer events over a preview canvas); store relative x/y. Live preview re-renders on change (requestAnimationFrame-throttled) at preview resolution (downscale source to max 1600 px for preview, but export uses full-res `applyWatermark` with font size scaled accordingly). DownloadBar exports full-res.
2. **Filters.vue (滤镜调色)** — preset thumbnails strip (render each preset on a 120 px thumbnail once), sliders for every adjustment with reset-per-slider and 全部重置. Live preview: CSS filter on a downscaled preview canvas for b/c/s/h/blur/gray/sepia/invert; when sharpen or vignette > 0, re-render the preview via `applyAdjustments` on the downscaled canvas (debounced 150 ms). Hold-to-compare button "按住查看原图". Export full-res via `applyAdjustments`.
3. **RemoveWatermark.vue (去水印)** — CanvasBrush with toolbar: 画笔 / 矩形, brush size slider (5–200), 橡皮擦 toggle, 撤销, 清除涂抹; options: 修复半径 (1–20, default 5), 算法 (TELEA 快速 / NS 平滑). Button 开始修复 (disabled if no mask) → shows loading "首次使用需加载 OpenCV（约 10MB）…" while `loadOpenCv`, then runs `inpaint`; result replaces the working image (history stack so user can 撤销修复, max 10) and the mask is cleared so user can paint & repair again. Before/after compare via ImagePreview `compare`. Info alert: "适合去除纯色或简单纹理背景上的文字、logo、小瑕疵；复杂背景效果有限。请仅处理你拥有版权或授权的图片。" DownloadBar.
4. **Mosaic.vue (马赛克打码)** — CanvasBrush (brush/rect), effect radio 马赛克 / 模糊, block size / blur radius slider, 应用 button applies effect to the working image (history + undo like above), DownloadBar.

## Acceptance criteria
- `npm run typecheck`, `npm test`, `npm run build` all pass.
- OpenCV is only in a lazily loaded chunk (not in RemoveWatermark's initial chunk nor the entry chunk). Add `build.chunkSizeWarningLimit` only if needed for the opencv chunk; do not suppress other warnings.
- New unit tests: anchorPoint, convolve3x3, maskBoundingBox, averageBlock.
- No `any` (opencv types come from the package; a narrow local type is fine if needed). `<script setup lang="ts">`. Every Mat deleted, every object URL revoked, every observer/listener removed on unmount.
- Don't write README/docs.

Finish with a short summary of files changed and anything incomplete.
