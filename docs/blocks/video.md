---
pageClass: feature-guide
---

<script setup>
import FeatureDemo from '../examples/FeatureDemo.vue'
</script>

# 视频

<div class="feature-summary">

## 介绍

播放已有视频、上传所选的视频，或通过文件 token 获取可访问的播放地址。视频使用文件节点 `fileBlock`，播放器支持进度、倍速、音量和全屏。

</div>

## 基础用法 {#demo}

<FeatureDemo name="video" />

## API

| 参数 | 说明 | 类型 | 可选值 | 默认值 |
| --- | --- | --- | --- | --- |
| `features.files` | 启用视频和文件入口 | `boolean` | true / false | true |
| `fileBlock.attrs.src` | 可播放的视频地址 | `string` | 浏览器支持的媒体 URL | — |
| `fileBlock.attrs.mimeType` | 识别视频类型 | `string` | 例如 `video/mp4` | — |
| `fileBlock.attrs.viewType` | 文件展示方式 | `string` | `Preview` / `Card` / `Inline` | `Card` |
| `uploadFile` | 选择或拖入文件后的上传函数 | `(file, context) => UploadFileResult` | 可同步或异步返回 | — |
| `resolveFileUrl` | 按 token 取当前用户可播放的视频地址 | `(token, node) => string \| { url, videoSources }`，支持异步返回 | — | — |

服务器返回 `{ url, mimeType, name }`，或者返回 `{ token, mimeType, name }` 并配置 `resolveFileUrl`。要长期使用，请保存稳定资源标识，在读取时重新鉴权。文件类型和大小限制见[文件与附件](/blocks/file)。

多档视频使用 token。`resolveFileUrl` 返回 `{ url, videoSources: { '360p': url360, '480p': url480 } }`。`url` 用于原画播放和下载，转码档位可省略。地址必须通过出网策略。可用时默认播放 480p，只有单源时显示原画，未提供的档位禁用。切档保留当前进度、播放状态和倍速。文档通过 token 引用媒体，播放地址无需写入正文。
