# AGENTS.md

面向在本仓库中工作的 AI 编码代理（Claude Code、Antigravity/Gemini 等）的说明。面向用户的介绍见 [README.md](README.md)。

## 项目概览

图片工具箱：纯浏览器端的图片处理 Web 应用，共 15 个工具（缩放、裁剪、旋转翻转、压缩、格式转换、Base64、加水印、去水印、滤镜、马赛克、批量处理、智能抠图、取色器、EXIF、拼图）。**没有后端**，所有图片处理都在浏览器本地完成，`npm run build` 产出静态站点。

技术栈：Vue 3（`<script setup lang="ts">`）+ TypeScript + Vite 8 + Element Plus（按需引入）+ vue-router（hash 模式）+ Vitest。

## 常用命令

```bash
npm install          # 安装依赖
npm run dev          # 开发服务器
npm run typecheck    # vue-tsc 类型检查
npm test             # Vitest 单元测试（src/**/*.test.ts，jsdom 环境）
npm run build        # 类型检查 + 生产构建，输出到 dist/
npm run preview      # 本地预览 dist/
```

提交前必须保证 `typecheck`、`test`、`build` 三项全部通过。

## 目录结构

```
src/
  core/         纯函数图片处理（不依赖 Vue），每个模块配套 *.test.ts
                load(解码) encode(编码) transform(缩放/旋转/裁剪) compress watermark
                filters inpaint(OpenCV) mosaic removeBg batch collage color exif base64 thumbnail
  workers/      encode.worker.ts — 通过 comlink 在 Worker 中运行 jsquash 编码器
  components/   ImageDropzone、ImagePreview、DownloadBar、CanvasBrush（涂抹蒙版，多个工具复用）
  composables/  useImageLoader（加载 + 大图提示）、useIsMobile
  layouts/      ToolLayout（侧边导航、暗色模式）
  views/        每个工具一个页面
  router.ts     路由 + `tools` 数组（工具元数据的唯一来源，首页和导航都从这里读取）
docs/tasks/     各开发阶段的任务说明（phase-1 ~ phase-5），可以作为设计参考
```

## 编码约定

- 图片处理逻辑写在 `src/core/`，返回**新的** canvas，不修改输入；页面只负责 UI。新增的纯函数要补单测。
- 新增工具：在 `src/router.ts` 的 `tools` 中登记，在 `src/views/` 新建页面，沿用已有页面的结构（`getToolByPath` 标题、`ImageDropzone`、`ImagePreview`、`DownloadBar`）。
- UI 文案用**简体中文**。不要使用 `any`。
- 资源要释放：`URL.createObjectURL` 都要 revoke；监听器和 `ResizeObserver` 在 `onUnmounted` 里移除；OpenCV 的 `Mat` 在 `finally` 中 `.delete()`；卸载时把大 canvas 的引用置空。
- 体积大的依赖一律用**动态 `import()`** 懒加载（jsquash、heic2any、utif、OpenCV、@imgly/background-removal、exifr、jszip），不能进入入口 chunk。

## 关键实现与注意事项

- **编码**：`encodeCanvas` 先把像素交给 Worker；Worker 出错或超时（编码 120 秒）时，退回主线程运行 jsquash，再不行退回 `canvas.toBlob`。`toBlob` 的结果必须校验 MIME（浏览器不支持某格式时会悄悄返回 PNG）。
- **Element Plus 样式**：只按需引入。命令式组件（`ElMessage`、`v-loading`）的 CSS 在 `src/main.ts` 中手动引入，**不要**再引入完整的 `element-plus/dist/index.css`（368KB）。
- **vite.config.ts**：
  - `optimizeDeps.include` 里列出了 element-plus 全部组件的样式入口，用来避免开发时首次进入工具出现 504 "Outdated Optimize Dep"；
  - `ignoreOnnxruntimeWasmAsset` 插件让构建跳过 onnxruntime 的 24MB wasm，抠图库运行时会通过 `wasmPaths` 从 IMG.LY CDN 加载这个文件；
  - `base: './'` 让构建产物可以部署在任意路径下。
- **OpenCV**（`@techstark/opencv-js` v5）：动态导入得到的是一个 Promise，`loadOpenCv()` 已处理好并做了缓存。构建时出现的 `crypto`/`fs` externalized 警告是 OpenCV 里 Node 分支引起的，可以忽略。
- **路由**：`router.onError` 会在懒加载 chunk 加载失败（通常是重新部署之后）时自动刷新一次页面。
- **许可证**：`@imgly/background-removal` 是 **AGPL-3.0**。闭源商用前需要替换或购买授权，不要移除 README 中的相关提示。

## 协作流程

本项目的分工：Claude（Opus）负责计划和评审，具体代码交给 Antigravity CLI（`agy`）调用 Gemini 4 Neon 编写：

```bash
agy -p "Read docs/tasks/phase-N.md and implement it. Only work inside this repository; do not install packages, do not touch git, do not access the network." \
  --model gemini-4-neon-high --mode accept-edits --sandbox --dangerously-skip-permissions --output-format stream-json
```

- agy 在无人值守模式下，只要有一条命令被拒绝，就会直接结束整个任务，所以需要 `--sandbox --dangerously-skip-permissions`。
- 评审时检查 `git status` 和 stream-json 中的 `CommandLine`，确认 agy 没有越界操作。**git 提交只由评审方进行。**

## 部署

`npm run build` 产出的 `dist/` 是纯静态文件，可以部署到任意静态服务器。配置 Web 服务器时注意：

- `.wasm` 文件必须以 `Content-Type: application/wasm` 返回，否则 `WebAssembly.instantiateStreaming` 会失败。有些 nginx 的 `mime.types` 里没有这一项，需要自己补上。
- `index.html` 不要缓存；`assets/` 下的文件名带 hash，可以长期缓存（`immutable`）。
- 建议对 JS、CSS、wasm 开启 gzip 或 brotli，OpenCV 压缩后约 4MB。
- 使用 Hash 路由，不需要 SPA fallback 重写。

**不要把服务器地址、域名、证书路径等部署信息写进仓库。**
