---
pageClass: feature-guide
---

<script setup>
import FeatureDemo from '../examples/FeatureDemo.vue'
</script>

# 保存与恢复

<div class="feature-summary">

## 介绍

把草稿保存在浏览器，或把编辑器接到应用自己的持久化服务。自动保存会在输入停顿后执行，手动保存可直接调用 `doc.save()`。

</div>

## 基础用法 {#demo}

<FeatureDemo name="persistence" />

## API

| 参数 | 说明 | 类型 | 可选值 | 默认值 |
| --- | --- | --- | --- | --- |
| `storage` | 内置浏览器保存模式 | `string` | `local` / `none` | `none` |
| `storageNamespace` | 单机稳定命名空间 | `string` | — | — |
| `tenantId` / `user.id` | 账号模式的租户与账号归属 | `string` | — | — |
| `documentId` | 草稿所属文档 | `string` | — | — |
| `autosave.enabled` | 启用自动保存 | `boolean` | true / false | true |
| `autosave.delay` | 连续输入结束后的等待毫秒数 | `number` | 非负数 | 650 |
| `persistence` | 自定义存取适配器 | `object` | `load`、`save` | — |
| `saveHtml` | 在保存记录中附带 HTML | `boolean` | true / false | false |

本地模式优先使用显式传入的 `content`，包括空字符串。省略 `content` 时，SDK 可以恢复当前作用域的草稿。本地键按租户、账号和文档隔离，也支持按单机命名空间和文档隔离。`DocumentRecord.revisionId` 随草稿保存，浏览器时间用于显示更新时间。

旧固定键草稿可在「本地快照」中导出。打开目标文档后，选择「恢复旧草稿」并确认即可复制到新作用域。宿主也可以调用 `doc.readLocalDraft({ legacy: true })` 查看，或调用 `doc.restoreLocalDraft({ legacy: true })` 请求确认。可用 `source: 'localstorage'` 指定旧降级数据的来源。

通过 `persistence`、`providers.persistence` 或已有 Session 注册宿主适配器。适配器实现 `load`、`save`、`snapshots`、`snapshot`、`restore`。失败会报告并保留重试入口。协作文档沿用协作扩展的正文和持久回执。关闭 `autosave.enabled` 后仍可手动保存。换文档或销毁前，按需 `await doc.save()`。复用同一实例切换文档时，传入匹配的 Session，再由 `setContent()` 或 `setContentAsync()` 应用新正文后即可保存。大文档接入见[优化参考](/guide/large-documents)。
