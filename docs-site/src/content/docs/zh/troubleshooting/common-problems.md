---
title: "Maglev 常见问题与解决方法"
description: "快速解答 Android 版 Maglev 中最常见的问题：种子停滞、文件丢失、速度缓慢、视频链接失败以及下载暂停，并给出每个问题的解决方法。"
sidebar:
  order: 2
---

## 下载卡在“等待中”

很可能是某条规则拦住了它。请检查：你是否在移动数据下开启了**仅使用 Wi-Fi**，在开启**仅在 VPN 下下载**时没有连接 VPN，电量低于限制，或不在计划任务的时间段内。请检查**设置 → 网络**、**电源**和**计划任务**。

## 息屏时停止

Android 或手机厂商可能让 Maglev 在后台进入休眠。参见[下载在后台停止时怎么办](/maglev/docs/troubleshooting/background)。

## 种子始终无法开始或没有节点

磁力链接至少需要一个已连接的节点来获取文件列表。请等待几分钟，检查 VPN 和网络设置，并确认其他种子可以正常工作。参见[种子错误信息](/maglev/docs/errors/torrents#metadata-timeout)。

## 视频提示需要登录

有些网站会通过账号验证隐藏公开或私密的帖子。打开**设置 → 视频网站 → 使用你账号的网站**，通过 Maglev 的浏览器登录。无痕标签页不会使用账号 Cookie。参见[视频网站错误信息](/maglev/docs/errors/video-sites#site-needs-login)。

## 保存到了错误的文件夹或找不到文件

默认情况下，Maglev 保存到 `Download/Maglev`。请在**设置 → 存储**中查看下载文件夹以及**按类型排序**是否开启。参见[文件保存到哪里](/maglev/docs/guides/storage-and-folders)。

## 应用在旧手机上启动时关闭

针对旧版 Android 7 的修复已包含在最近的版本中。请安装适合你手机架构的最新发布版 APK（旧款 32 位手机使用 `armeabi-v7a`，大多数现代手机使用 `arm64-v8a`）。参见[安装 Maglev](/maglev/docs/start/install)。

## 分享到 Maglev 没有反应

请尝试复制链接并打开**传输**；Maglev 会在顶部的横条中提供复制的链接。如果某个应用分享的链接格式有问题，请通过**设置 → 关于 → 报告 bug**报告。
