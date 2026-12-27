---
pageClass: feature-guide
---

<script setup>
import FeatureDemo from '../examples/FeatureDemo.vue'
</script>

# 导入导出

<div class="feature-summary">

## 介绍

在「配置场景」中选择「限制导入格式，PDF 排在导出首位」，可直接试用并复制代码。导入前会要求确认替换正文，点取消可保留原文。默认入口按需加载 Word 转换依赖。

本页对应 0.14.15 和内网版 0.14.14-intranet.6。较早版本请使用 `print`，菜单可能按内置顺序显示。

</div>

## 基础用法 {#demo}

<FeatureDemo name="import-export" />

## 文件类型与确认

`md` 接受 .md、.markdown、.mark、.txt，`docx` 接受 .doc 和 .docx。旧 Word 仅提取文字。需导入 Confluence HTML ZIP 时显式加入 `confluence`。选择文件后先确认替换内容。取消时不读取正文，确认后锁定编辑并复核权限、文档和会话。导入遇到可恢复的失败项时，按界面提示重试或回滚。

## API

| 参数 | 说明 | 类型 | 可选值 | 默认值 |
| --- | --- | --- | --- | --- |
| `features.importExport` | 一起开关导入、导出入口 | `boolean` | true / false | true |
| `importExport.importEnabled` | 显示导入入口 | `boolean` | true / false | true |
| `importExport.exportEnabled` | 显示导出入口 | `boolean` | true / false | true |
| `importExport.importFormats` | 可导入的格式和排列顺序 | `string[]` | html / json / md / docx / confluence | html / json / md / docx |
| `importExport.exportFormats` | 可导出的格式和排列顺序 | `string[]` | html / json / md / txt / docx / pdf（兼容 print） | 全部 |

## 配置

```js
new LarkDoc({
  element: '#editor',
  features: { importExport: true },     // 总闸：false 时两个入口一起消失
  importExport: {
    importEnabled: true,                 // false = 只留导出
    exportEnabled: true,                 // false = 只留导入
    importLabel: '导入', exportLabel: '导出',
    importFormats: ['html', 'json', 'md', 'docx'],
    exportFormats: ['html', 'json', 'md', 'txt', 'docx', 'pdf'],
  },
})
```

三层逐级收窄，按需组合：

| 层 | 作用 | 例子 |
| --- | --- | --- |
| `features.importExport` | 两个入口一起开关 | `false` |
| `importEnabled` / `exportEnabled` | 只关其中一个入口 | `importEnabled: false` |
| `importFormats` / `exportFormats` | 格式白名单 + 顺序 | `exportFormats: ['md', 'html']` |

已创建的编辑器也可以直接更新。例如只允许导入 Word、Markdown，导出菜单依次显示 PDF、Word 和 JSON。

```js
doc.patchProps({
  config: {
    importExport: {
      importFormats: ['docx', 'md'],
      exportFormats: ['pdf', 'docx', 'json'],
    },
  },
})
```

## 格式对照

| id | 导入 | 导出 | 说明 |
| --- | --- | --- | --- |
| `html` | `.html` `.htm` | ✅ | 媒体写法由 `media.htmlMode` 决定，见[图片](/blocks/image) |
| `json` | `.json` | ✅ | **唯一无损往返**格式，要来回编辑就用它 |
| `md` | `.md` `.markdown` | ✅ | 导出是简化版，表格 / 分栏 / 高亮块退化成顺序文本 |
| `docx` | `.docx` | ✅ | 导出 Word 文档，无法转换的公式和图表以源码保留 |
| `txt` | — | ✅ | 只有正文文字 |
| `pdf` 或 `print` | — | ✅ | 「打印 / PDF」只打印当前正文，包含折叠内容。在浏览器中选「另存为 PDF」，取消勾选「页眉和页脚」可去掉网址和日期 |

几个细节：

- 两边格式互不影响：只允许导入 Markdown 的同时导出全部格式，是合法配置；
- `importFormats` 同时决定文件选择框的 `accept`，选中白名单外的扩展名会被挡下并提示，不会静默失败；
- 按配置顺序去重，`pdf` 和 `print` 是同一个选项。空数组或全部无效时恢复默认列表。需要彻底关闭某个入口时，把对应的 `importEnabled` 或 `exportEnabled` 设为 `false`。
