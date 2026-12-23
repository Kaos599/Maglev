---
title: "为 Maglev 文档做贡献"
description: "了解如何报告 Maglev 文档中的错误、编辑 Markdown 或 MDX 页面、运行生成脚本和文案检查，并在本地构建、预览和检查该文档网站。"
sidebar:
  order: 2
---

Maglev 文档位于 [Maglev 仓库](https://github.com/Kaos599/Maglev)的 `docs-site/` 中。它们使用 Markdown 和 MDX 编写，由 Astro 和 Starlight 构建，并发布在 [harshdayal.dev/maglev/docs](https://harshdayal.dev/maglev/docs)。

## 报告错误

在 [GitHub](https://github.com/Kaos599/Maglev/issues) 上提交 issue，并附上页面地址、出错的句子以及你期望的表述。附上截图会更有帮助。如果你已经知道如何修复，可以直接提交拉取请求。

## 编辑页面

每个页面都有一个**编辑页面**链接，会在 GitHub 上打开它。在那里编辑文件，并向 `dev` 提交拉取请求。请将更改限制在一个页面和一个原因之内，以便审核。

## 不要编辑生成的页面

有些页面是自动生成的，开头会有一条注释说明生成它们的脚本。你的编辑会被下一次 `npm run gen` 覆盖。请改为编辑源文件：

- `docs-site/data/settings-notes.yaml`：设置说明、默认值和提示
- `docs-site/data/error-notes.yaml`：错误信息和处理方法
- `docs-site/data/sites-extra.yaml`：受支持网站的说明

其他生成的页面跟随应用变化：应用的设置、错误代码、支持的域名、提示和发布说明。当应用发生变化时，运行 `npm run gen` 并提交结果。

## 文案与风格

用平实、平静的英语对一个人说话，使用现在时。按钮和设置要按界面上的原样写出，并用**粗体**表示。句子要短，每句只表达一个意思。说明发生了什么以及接下来该做什么。不要使用感叹号、营销词汇、填充词，也不要在用户页面中使用引擎内部实现或原始哈希之类的术语。法律陈述保持中立：Maglev 不托管任何内容，下载是否合法取决于内容和你所在的国家/地区。

## 本地构建与检查

你需要 Node 22.23.4 或更高版本。在仓库根目录运行：

```bash
cd docs-site
npm ci
npm run gen
npm run lint:voice
npm run build
```

- `npm ci` 安装锁定版本的依赖。
- `npm run gen` 重新生成自动生成的页面。修改说明文件后请再次运行。
- `npm run lint:voice` 检查手写页面中的禁用词和风格规则。
- `npm run build` 检查生成的页面是否为最新、运行文案检查，然后构建网站及其链接。

`npm run dev` 会在你编写时提供网站服务，`npm run preview` 提供构建后的版本。如果你只修改文字，`npm run lint:voice` 是最快的检查。

## 为应用做贡献

如需修改 Maglev 应用本身的代码，请阅读 [CONTRIBUTING.md](https://github.com/Kaos599/Maglev/blob/dev/CONTRIBUTING.md) 和公共手册，从 [handbook/README.md](https://github.com/Kaos599/Maglev/blob/dev/handbook/README.md) 开始。它涵盖架构、测试、状态机，以及如何让拉取请求更容易合并。
