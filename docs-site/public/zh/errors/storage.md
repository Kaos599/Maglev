# 存储错误信息与解决方法

_解决 Maglev 中关于可用空间不足、SD 卡上的 FAT32 4 GB 限制、文件夹丢失、只读路径以及 Android 权限的存储错误信息，并说明每种情况下如何修复。_

关于保存文件、可用空间、SD 卡或文件夹权限的信息。

相关：[文件保存到哪里](/maglev/docs/guides/storage-and-folders)

## 信息

### 存储空间已满

你的手机没有足够的可用空间来完成此下载。

**该怎么做：** 请通过存储提示释放空间，或删除旧文件，然后继续。

相关：[文件保存到哪里](/maglev/docs/guides/storage-and-folders)

代码：DISK_FULL

### 无法保存到此文件夹

Android 已收回 Maglev 对所选下载文件夹的访问权限。

**该怎么做：** 点按**重新选择文件夹**并选择你的文件夹。

相关：[文件保存到哪里](/maglev/docs/guides/storage-and-folders)

代码：PERMISSION

### 存储不可用

所选文件夹或 SD 卡已卸载或断开连接。

**该怎么做：** 请重新插入 SD 卡，或点按**重新选择文件夹**切回 `Download/Maglev`。

相关：[文件保存到哪里](/maglev/docs/guides/storage-and-folders)

代码：STORAGE_UNAVAILABLE

### 文件超出此存储的限制

较旧的 FAT32 SD 卡无法存储大于 4 GB 的单个文件。

**该怎么做：** 请改为保存到内部存储（`Download/Maglev`）。

相关：[文件保存到哪里](/maglev/docs/guides/storage-and-folders)

代码：FILE_TOO_LARGE

### 无法将文件复制到你的文件夹

Maglev 已完成下载，但无法将它移动到你所选的文件夹。

**该怎么做：** 请检查可用空间和文件夹权限，然后点按**重试**。

代码：COPY_FAILED
