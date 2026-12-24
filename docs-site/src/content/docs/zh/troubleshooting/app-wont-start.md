---
title: "下载器未能启动怎么办"
description: "解决 Android 版 Maglev 中“下载器未能启动”的错误，逐步检查存储空间不足、更新损坏、权限以及官方 APK 等问题，并提供恢复步骤。"
sidebar:
  order: 4
---

当内置下载器无法加载或启动时，Maglev 会显示**下载器未能启动**。此时 Maglev 绝不会显示虚假的下载进度。

## 可以尝试的操作

1. 在屏幕上点按**启动下载器**（或**重试**）。
2. 如果错误涉及存储或权限，请点按**重新选择文件夹**，并选择 `Download/Maglev` 或其他可写入的文件夹。
3. 重启手机，然后再次打开 Maglev。
4. 从 [GitHub Releases](https://github.com/Kaos599/Maglev/releases/latest) 重新安装与你的手机匹配的最新 APK（大多数手机使用 `arm64-v8a`，较旧的 32 位手机使用 `armeabi-v7a`，或使用 `universal`）。

如果仍然失败，请在有**复制详情**按钮时点按它，并按照[报告 bug](/maglev/docs/troubleshooting/report-a-bug)的说明操作。
