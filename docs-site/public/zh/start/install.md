# 在 Android 上安装 Maglev

_不到一分钟即可在 Android 7.0 或更高版本上安装 Maglev：为你的手机架构选择合适的 APK，验证签名密钥，并让应用始终保持更新。_

**快速回答：**下载 Maglev-v1.7-universal.apk（适用于任何 Android 7.0+ 手机），打开它并点按 **安装**。免费、开源，无需账号。

## 4 步完成安装

1. 打开 [Maglev 下载页面](https://harshdayal.dev/maglev#install)或 [GitHub 上的最新版本](https://github.com/Kaos599/Maglev/releases/latest)。
2. 下载适合你手机的推荐 APK（大多数手机使用 `arm64-v8a`；如果不确定，就选 `universal`）。
3. 打开下载的文件并点按**安装**。如果 Android 询问，请允许你的浏览器或文件管理器从该来源安装应用。
4. 打开 **Maglev**，按照首次启动的界面允许通知并选择下载文件夹。

## 只信任官方来源

请只从 [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) 或 [harshdayal.dev/maglev](https://harshdayal.dev/maglev) 安装 Maglev。

Maglev 是一款 Android 应用，适用于手机、平板、Chromebook 和模拟器，需要 Android 7.0 或更高版本。Android 应用是唯一的官方 Maglev。

## 更新

在 Maglev 中打开**设置 → 更新 → 检查更新**来安装新版本。视频支持（yt-dlp）会在 Wi-Fi 下通过**设置 → 视频网站**单独更新。

## 高级选项

  ### 该选哪个 APK 文件？（下载体积更小）

GitHub 上的每个版本都包含四个文件。当前版本：**1.7**。

        文件
        适用场景

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### 使用 Obtainium 自动更新

如果你使用 Obtainium，请添加以下仓库地址以自动追踪版本更新：

  ```
https://github.com/Kaos599/Maglev
```

  ### 检查文件是否为正版（SHA-256 指纹）

每个官方 Maglev APK 都用相同的证书签名。它的 SHA-256 指纹是：

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

你也可以将文件哈希与 GitHub 发布页面上的 SHA256SUMS 进行比对，或运行 apksigner verify --print-certs &lt;file.apk&gt;。
