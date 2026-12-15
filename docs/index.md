# LarkDoc 开发文档

从左侧选择功能，在同一页试用编辑器、复制 Vue 3 代码和查参数。功能页演示直接使用本次构建的 LarkDoc 0.14.15。

## 本版接入要点

- [配置导入导出](/blocks/import-export#demo)可分别限制格式并指定顺序。选择「打印 / PDF」只输出当前正文，包括折叠内容。
- [精简工具栏](/guide/configuration)可把模板、导入、导出收进「更多」。窄屏下这三个入口集中在「文档操作」分组。
- [Windows 离线安装](/guide/intranet-migration)提供 Vue 2 和 Vue 3 两种启动方式。

第一次接入可以先跑一个最小工程。[快速开始](/guide/getting-started) · [选择接入环境](/examples/)

## 常用功能

| 要完成的事 | 步骤和代码 |
| --- | --- |
| 给文字加格式 | [标题](/blocks/heading#demo)、[加粗与斜体](/blocks/marks#demo) |
| 在正文里组织内容 | [表格](/blocks/table#demo)、[列表](/blocks/lists#demo)、[分栏](/blocks/columns#demo) |
| 加入图片和公式 | [图片](/blocks/image#demo)、[图片上传](/blocks/uploader#demo)、[数学公式](/blocks/math#demo)、[视频](/blocks/video#demo) |
| 接入应用能力 | [评论](/blocks/comment#demo)、[协同与权限](/guide/collaboration#demo)、[导入导出](/blocks/import-export#demo) |

::: warning 项目声明
本项目为**个人学习用途**的开源练习项目，界面与交互模仿飞书文档（Lark Docs），
**与飞书 / 字节跳动无任何关联、非官方产物、禁止商用**，侵权等后果由使用者自负。
详见[背景与免责声明](/guide/about)。
:::
