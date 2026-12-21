---
title: "关于 Android 版 Maglev 的常见问题"
description: "关于 Maglev 的常见问题：费用、安全性、广告、开源代码、支持的 Android 版本、iPhone 版本、应用更新以及换新手机时如何迁移数据。"
sidebar:
  order: 1
---

## Maglev 免费吗？有广告或跟踪吗？

Maglev 基于 GPL-3.0 免费开源。Maglev 没有广告、没有分析统计，也不需要账号。

## Maglev 有 iPhone 版本吗？

Maglev 是一款 Android 应用，适用于手机、平板、Chromebook 和模拟器，需要 Android 7.0 或更高版本。Android 应用是唯一的官方 Maglev。

## Maglev 支持哪些 Android 版本？

Maglev 可在 Android 7.0 或更高版本上运行。

## 应该下载哪个 APK 文件？

大多数现代手机使用 `arm64-v8a`。较旧的 32 位手机使用 `armeabi-v7a`，Chromebook 和模拟器使用 `x86_64`，而 `universal` 适用于任何 Android 设备。参见[安装 Maglev](/maglev/docs/start/install)。

## 安装 Maglev 安全吗？

Maglev 在 GitHub 上开源，每个官方 APK 都用相同的证书签名，因此你可以在[安装 Maglev](/maglev/docs/start/install)中验证它的 SHA-256 指纹和 `SHA256SUMS`。

## 能把 Maglev 的设置迁移到新手机吗？

Maglev 提供**设置 → 备份与恢复**，可导出设置并迁移到新手机。备份中从不包含 API 密钥。

## Maglev 与其他下载器有什么不同？

在 [harshdayal.dev/maglev/compare](https://harshdayal.dev/maglev/compare) 将 Maglev 与其他 Android 下载器进行对比。

## 如何支持 Maglev？

在 GitHub 上为项目加星、报告清晰的 bug，或访问 [harshdayal.dev/maglev/sponsor](https://harshdayal.dev/maglev/sponsor)。
