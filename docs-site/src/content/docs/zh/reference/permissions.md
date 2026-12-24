---
title: "Maglev 使用的 Android 权限"
description: "Maglev 声明的每一项 Android 权限、需要它的具体功能、之后如何关闭，以及 Maglev 从不请求的敏感权限，让你清楚知道应用能访问什么。"
sidebar:
  order: 4
---

Maglev 只请求下载器需要的权限。大多数是普通权限，Android 会在安装时直接授予，无需弹窗。只有通知（Android 13 及更新版本）、存储（Android 10 及更旧版本），以及首次启动时点按**允许**获得的电池豁免会弹出请求。

## Maglev 声明的权限

| 权限 | Maglev 使用它的原因 |
| --- | --- |
| `INTERNET` | 下载文件和种子、打开视频页面并检查新版本。 |
| `ACCESS_NETWORK_STATE` | 读取你是否在线，以及连接是 Wi-Fi 还是移动数据，以便应用“仅使用 Wi-Fi”等网络规则。 |
| `CHANGE_NETWORK_STATE` | 让 Boost 在下载同时使用 Wi-Fi 时请求移动数据连接，从而两者并行。 |
| `ACCESS_WIFI_STATE` | 读取你是否连接 Wi-Fi（用于“仅使用 Wi-Fi”），并在下载时保持 Wi-Fi 锁定。它不会读取你的网络名称。 |
| `WAKE_LOCK` | 在下载运行时让处理器和 Wi-Fi 保持唤醒，以免息屏时中断。 |
| `FOREGROUND_SERVICE` | 在带通知的前台服务中运行下载，这样当你离开应用时 Android 也不会停止它们。 |
| `FOREGROUND_SERVICE_DATA_SYNC` | 声明用于在后台传输数据的服务类型。 |
| `FOREGROUND_SERVICE_SPECIAL_USE` | 声明在 Android 14 及更新版本上用于点对点传输的服务类型，该类型没有六小时限制。 |
| `POST_NOTIFICATIONS` | 显示下载进度、完成提示和服务通知。在 Android 13 及更新版本上，Maglev 必须先获得 Android 的许可才能发送通知。 |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | 在首次启动时打开电池设置界面，让你可以让 Maglev 持续运行。Android 会显示自己的确认提示。 |
| `WRITE_EXTERNAL_STORAGE` | 在 Android 10 及更旧版本上把完成的文件保存到 Download/Maglev。它仅限这些版本，因此更新的 Android 不会请求它。 |

引擎模块还声明了两个普通权限：`RECEIVE_BOOT_COMPLETED`，用于在重启或应用更新后恢复未完成的下载；以及 `POST_PROMOTED_NOTIFICATIONS`，让下载通知在 Android 16 及更新版本上以实时更新（Live Update）的形式显示。

## 更新器权限

应用内更新器会把这些权限添加到清单中。为应用商店构建的版本会去掉更新器和这些权限，因为商店会自行安装更新。

| 权限 | 更新器使用它的原因 |
| --- | --- |
| `REQUEST_INSTALL_PACKAGES` | 把下载好的 Maglev APK 交给 Android 的安装程序。 |
| `UPDATE_PACKAGES_WITHOUT_USER_ACTION` | 让来自同一安装器的更新在 Android 12 及更新版本上跳过确认界面。 |
| `ENFORCE_UPDATE_OWNERSHIP` | 让更新器在 Android 14 及更新版本上声明更新的所有权，以便 Android 接受它。 |

## Maglev 不请求的权限

Maglev 从不请求位置权限。它也不请求联系人、相机、麦克风、电话、短信或悬浮窗权限。悬浮窗（`SYSTEM_ALERT_WINDOW`）、生物识别（`USE_BIOMETRIC`）和指纹（`USE_FINGERPRINT`）权限被明确屏蔽，因此即使某个库请求它们，也不会进入应用。Maglev 不使用其中任何一项。
