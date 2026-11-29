import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

export type ToolGroup = '基础' | '编辑' | '高级'

export const toolGroups: ToolGroup[] = ['基础', '编辑', '高级']

export interface ToolMeta {
  path: string
  name: string
  desc: string
  icon: string
  group: ToolGroup
}

export const tools: ToolMeta[] = [
  {
    path: '/resize',
    name: '缩放',
    desc: '按像素或比例调整图片尺寸',
    icon: 'FullScreen',
    group: '基础',
  },
  {
    path: '/crop',
    name: '裁剪',
    desc: '自由或按比例裁剪图片区域',
    icon: 'Crop',
    group: '基础',
  },
  {
    path: '/rotate',
    name: '旋转翻转',
    desc: '旋转任意角度或水平垂直翻转',
    icon: 'RefreshRight',
    group: '基础',
  },
  {
    path: '/compress',
    name: '压缩',
    desc: '在画质与体积之间高效压缩图片',
    icon: 'TakeawayBox',
    group: '基础',
  },
  {
    path: '/convert',
    name: '格式转换',
    desc: '支持 JPG、PNG、WebP、AVIF 互转',
    icon: 'Switch',
    group: '基础',
  },
  {
    path: '/watermark',
    name: '加水印',
    desc: '为图片添加文字或图片平铺水印',
    icon: 'Stamp',
    group: '编辑',
  },
  {
    path: '/remove-watermark',
    name: '去水印',
    desc: '涂抹选区快速消除图片水印瑕疵',
    icon: 'MagicStick',
    group: '编辑',
  },
  {
    path: '/filters',
    name: '滤镜调色',
    desc: '调节亮度、对比度、饱和度与滤镜',
    icon: 'Operation',
    group: '编辑',
  },
  {
    path: '/mosaic',
    name: '马赛克打码',
    desc: '局部涂抹马赛克或高斯模糊保护隐私',
    icon: 'Grid',
    group: '编辑',
  },
  {
    path: '/collage',
    name: '拼图',
    desc: '多张图片网格或长图自由拼接',
    icon: 'Picture',
    group: '编辑',
  },
  {
    path: '/base64',
    name: 'Base64 转换',
    desc: '图片与 Base64 编码双向互转',
    icon: 'DocumentCopy',
    group: '高级',
  },
  {
    path: '/batch',
    name: '批量处理',
    desc: '批量缩放、压缩、转换并打包下载',
    icon: 'Files',
    group: '高级',
  },
  {
    path: '/remove-bg',
    name: '智能抠图',
    desc: '本地自动识别主体并去除背景',
    icon: 'Scissor',
    group: '高级',
  },
  {
    path: '/color-picker',
    name: '取色器',
    desc: '吸取图片像素颜色与提取调色板',
    icon: 'Brush',
    group: '高级',
  },
  {
    path: '/exif',
    name: 'EXIF 信息',
    desc: '查看拍摄参数或一键清除隐私元数据',
    icon: 'InfoFilled',
    group: '高级',
  },
]

export function getToolByPath(path: string): ToolMeta | undefined {
  return tools.find((item) => item.path === path)
}

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'Home',
    component: () => import('@/views/Home.vue'),
  },
  {
    path: '/resize',
    name: 'Resize',
    component: () => import('@/views/Resize.vue'),
  },
  {
    path: '/crop',
    name: 'Crop',
    component: () => import('@/views/Crop.vue'),
  },
  {
    path: '/rotate',
    name: 'Rotate',
    component: () => import('@/views/Rotate.vue'),
  },
  {
    path: '/compress',
    name: 'Compress',
    component: () => import('@/views/Compress.vue'),
  },
  {
    path: '/convert',
    name: 'Convert',
    component: () => import('@/views/Convert.vue'),
  },
  {
    path: '/base64',
    name: 'Base64',
    component: () => import('@/views/Base64.vue'),
  },
  {
    path: '/watermark',
    name: 'Watermark',
    component: () => import('@/views/Watermark.vue'),
  },
  {
    path: '/remove-watermark',
    name: 'RemoveWatermark',
    component: () => import('@/views/RemoveWatermark.vue'),
  },
  {
    path: '/filters',
    name: 'Filters',
    component: () => import('@/views/Filters.vue'),
  },
  {
    path: '/mosaic',
    name: 'Mosaic',
    component: () => import('@/views/Mosaic.vue'),
  },
  {
    path: '/batch',
    name: 'Batch',
    component: () => import('@/views/Batch.vue'),
  },
  {
    path: '/remove-bg',
    name: 'RemoveBg',
    component: () => import('@/views/RemoveBg.vue'),
  },
  {
    path: '/color-picker',
    name: 'ColorPicker',
    component: () => import('@/views/ColorPicker.vue'),
  },
  {
    path: '/exif',
    name: 'Exif',
    component: () => import('@/views/Exif.vue'),
  },
  {
    path: '/collage',
    name: 'Collage',
    component: () => import('@/views/Collage.vue'),
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/',
  },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

// 重新部署后旧页面请求的懒加载 chunk 可能已不存在：自动刷新一次以获取新版本
const CHUNK_RELOAD_KEY = 'chunk-reload-at'
router.onError((error: unknown, to) => {
  const message = error instanceof Error ? error.message : String(error)
  if (!/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(message)) {
    return
  }
  let last = 0
  try {
    last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0)
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
  } catch {
    // sessionStorage 不可用时也只尝试刷新
  }
  if (Date.now() - last > 10_000) {
    window.location.hash = to.fullPath
    window.location.reload()
  }
})

export default router
