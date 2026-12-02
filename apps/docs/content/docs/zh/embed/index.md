---
title: '嵌入评论'
description: '为普通 HTML、静态站点或 CMS 选择接入方式，同一站点和页面标识共享一个讨论串。'
order: 2
---

## 准备三个值

- `endpoint` 是浏览器可访问的 Blua 网关。例如 `https://blua.example`。把下面代码中的示例地址换成自己的地址。
- `site-key` 在 **设置 → 站点** 中创建。把承载文章的网站加入这个站点的允许来源，每行一个完整来源。
- `page-key` 标识一篇文章。用不会随标题、查询参数或显示语言改变的 ID。翻译版需要独立讨论时，可以为每个版本分配不同的键。

## HTML

```html
<script type="module" fetchpriority="low" src="https://blua.example/embed/lazy.js"></script>
<blua-comments
  endpoint="https://blua.example"
  site-key="garden"
  page-key="spring-swallows"
  locale="zh"
>
  <blua-lazy></blua-lazy>
</blua-comments>
```

每页加载一次模块，将元素放在要显示评论的位置。客户端路由切换文章时，同步更新 `page-key`。[框架接入](/docs/embed/frameworks)包含组件和 SSR 示例。

评论区距离视口 600 像素时，加载器会同时请求组件和首批评论。首批最多 8 条主评论，每条预览 1 条回复，读者可继续加载。可上传 JPEG、PNG 或 WebP，原图最大 16 MiB、5000 万像素，每边最多 12,000 像素。服务器将其压缩成静态 WebP，长边最多 1600 像素，文件最大 768 KiB。配图靠近视口时才加载，按原比例显示，预览最大 420 × 320 CSS 像素。点击配图可查看大图。

## iframe

在 CMS 的 HTML 或 iframe 区块中使用网关提供的 `/embed` 页面。`referrerpolicy="origin"` 允许网关验证嵌入来源。

```html
<iframe
  id="discussion"
  title="文章评论"
  src="https://blua.example/embed?siteKey=garden&amp;pageKey=spring-swallows&amp;locale=zh"
  referrerpolicy="origin"
  loading="lazy"
  height="640"
  style="width: 100%; border: 0"
></iframe>
```

固定高度的 iframe 可以滚动。宿主允许模块脚本时，可用网关附带的辅助模块自动调高。单页应用卸载 iframe 时调用返回的清理函数。

```html
<script type="module">
  import { connectBluaFrame } from 'https://blua.example/embed/host.js';
  const disconnect = connectBluaFrame(document.querySelector('#discussion'));
</script>
```

如果宿主统一清除来源信息，可以在 iframe URL 中加入已登记且经过 URL 编码的 `parentOrigin`。在宿主的 CSP 中允许网关作为 `frame-src`。
