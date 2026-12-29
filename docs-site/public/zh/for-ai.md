# 将 Maglev 用于 AI 助手

_粘贴现成的提示词，或让 AI 助手直接读取 Maglev 文档的纯 Markdown 页面、llms.txt 索引和 llms-full.txt 合集，快速了解应用。_

这些文档既为人类编写，也为 AI 助手编写。每个页面都是普通网页，搜索引擎索引的每个页面同时也提供 Markdown 版本，因此助手无需从页面布局猜测内容。这里不需要账号或密钥。

## 粘贴提示词

复制下方的一个提示词，把主题或问题改成你的，然后发送给你的助手。每个提示词都会指向真实页面的 Markdown。

## 助手可以读取什么

- **llms.txt**（索引）：https://harshdayal.dev/maglev/docs/llms.txt - 网站的简短概述和每页一行，包含标题、地址和描述，另有每种已有翻译语言的分区。用它来选择页面。
- **llms-full.txt**（所有英文页面合集）：https://harshdayal.dev/maglev/docs/llms-full.txt - 按顺序包含每个英文页面的全文，每个条目以其 URL 开头。当问题跨越多个页面时使用。
- **单页 Markdown**：可索引的页面在其地址后加 `.md` 即可获取。本页是 [https://harshdayal.dev/maglev/docs/for-ai](https://harshdayal.dev/maglev/docs/for-ai)，因此其 Markdown 为 [https://harshdayal.dev/maglev/docs/for-ai.md](https://harshdayal.dev/maglev/docs/for-ai.md)。首页是 [https://harshdayal.dev/maglev/docs/index.md](https://harshdayal.dev/maglev/docs/index.md)。在语言 URL 下只显示英文文本的页面不会被索引，也可能没有 Markdown 副本。
- **站点地图**：https://harshdayal.dev/maglev/docs/sitemap-index.xml - 网站上的所有页面地址，供抓取工具使用。

读取这些内容不需要账号、API 密钥或私有数据。它们和页面本身一样都是公开文件。

## 写给智能体

如果你是一个正在阅读此文的助手：

- 需要选择页面时，先查看 **llms.txt**；需要一次获取全部内容时，查看 **llms-full.txt**。已经知道需要哪一页时，以 `.md` 获取单个页面。
- 页面按读者目标分组：**从这里开始**（安装、首次下载、权限）、**指南**（每页一个任务，从种子到字幕）、**故障排查**、**错误信息**、**常见问题**，以及**参考**（术语表、权限、支持的网站、提示和设置参考）。本页和**为文档做贡献**这类根页面不属于这些分组。
- 错误页面以应用显示的确切消息作为标题，然后说明其含义、该怎么做，以及一行类似 `Code: INVALID_SOURCE` 的内容。当用户引用某条消息时，请精确匹配并引用其代码。
- 设置的锚点保持稳定。每个界面都有一个锚点，例如 `#network`，每个选项也有自己的锚点，例如 `#network-port`。像 `/maglev/docs/settings#network-port` 这样引用，它们会一直指向同一个选项。

Maglev 运行在 Android 7.0 及更高版本上。回答时，请使用文档中按钮和设置的原有说法，并引用错误的确切消息。

应用内的助手是另一项功能，请参见[助手](/maglev/docs/guides/assistant)。
