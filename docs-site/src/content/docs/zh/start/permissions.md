---
title: "权限与首次启动设置"
description: "了解 Maglev 在 Android 上首次启动时的权限界面会请求什么，允许或跳过每一项分别会发生什么，以及之后在哪里修改这些权限选择。"
sidebar:
  order: 2
---

第一次打开 Maglev 时，几个简短的界面会设置通知、下载文件夹、后台运行和移动数据。你可以接受每一项，也可以直接继续，所有选择之后都能更改。

## 按顺序的各个步骤

1. **欢迎。** 点按**开始使用**进入下一步。**跳过设置**会立即完成设置，并保留默认设置。

2. **通知**（仅限 Android 13 及更高版本）。Maglev 请求在下载完成时通知你并显示进度。**允许**会打开 Android 的通知请求。**暂不**则跳过。Android 12 及更早版本不会显示这一步，因为这些版本没有需要请求的通知权限。

3. **下载文件夹。** 界面显示已完成文件的保存位置，默认是 `Download/Maglev`。**使用此文件夹**会保留它。**选择其他文件夹…** 会打开 Android 的文件夹选择器。**跳过**会保留当前文件夹。在 Android 10 及更早版本上，**使用此文件夹**还会请求存储权限，因为保存到公共文件夹需要它。如果你拒绝，这一步会显示警告并保持打开。如果你选择的文件夹无法直接写入，Maglev 会在每个文件完成后把它复制进去，界面也会说明这一点。

4. **保持运行。** Android 可能为了省电而停止下载。**允许**会打开 Android 的电池设置，并请求让 Maglev 不受限制，以便下载在后台继续。**跳过**会保持当前设置不变。

5. **移动数据。** 选择**仅使用 Wi-Fi**或 **Wi-Fi 和移动数据**，然后点按**继续**。初始选中 **Wi-Fi 和移动数据**。**仅使用 Wi-Fi** 会让下载等到你连接 Wi-Fi 后才开始。**继续**会保存选择并完成设置。

## 界面外观

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="首次启动：下载几乎任何链接，包含开始使用和跳过设置。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="通知步骤：完成时通知你，包含允许和暂不。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="下载文件夹步骤：Download/Maglev，包含使用此文件夹、选择其他文件夹…和跳过。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="保持运行步骤：保持运行，包含允许和跳过。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="移动数据步骤：仅使用 Wi-Fi 或 Wi-Fi 和移动数据，包含继续。" width="540" height="1200" loading="lazy" />
  </figure>
</div>

## 如果点按暂不或跳过

- 通知：Maglev 无法显示下载进度或完成提示，Android 也不会显示其下载服务通知。应用打开时下载仍会运行，但 Android 更可能在后台停止它们。
- 下载文件夹：Maglev 会保留界面上已显示的文件夹。
- 保持运行：不会有任何改变，Android 可能在手机闲置时停止下载。
- 在欢迎界面点按**跳过设置**：将应用所有默认设置，包括通过移动数据下载。

## 之后更改选择

- 通知：Android 设置 → 应用 → Maglev → 通知。
- 电池：Android 设置 → 应用 → Maglev → 电池，然后允许不受限制的后台使用。具体名称取决于你的 Android 版本。
- 下载文件夹：在 Maglev 中，设置 → 存储。
- 移动数据：在 Maglev 中，设置 → 网络 → 仅使用 Wi-Fi。
- Android 10 及更早版本的存储权限：Android 设置 → 应用 → Maglev → 权限 → 存储。
