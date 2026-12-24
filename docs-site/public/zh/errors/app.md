# 应用启动错误信息与解决方法

_解决 Maglev 显示“下载器未能启动”时的错误信息，包括缺少原生库、存储空间不足以及 Android 启动失败等情况，并提供具体的恢复步骤。_

Maglev 无法启动下载器时显示的信息。

相关：[下载器未能启动](/maglev/docs/troubleshooting/app-wont-start)

## 信息

### 下载器未能启动

应用的原生下载器部分加载失败。

**该怎么做：** 点按**启动下载器**。如果问题反复出现，请重新安装与你的手机匹配的 APK。

相关：[应用无法启动](/maglev/docs/troubleshooting/app-wont-start)

代码：ENGINE_UNAVAILABLE

### 下载器未在运行

Maglev 在下载器完成启动之前尝试添加任务。

**该怎么做：** 点按**启动下载器**，然后重试。

相关：[应用无法启动](/maglev/docs/troubleshooting/app-wont-start)

代码：NOT_INITIALIZED
