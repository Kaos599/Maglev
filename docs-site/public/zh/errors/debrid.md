# Debrid 错误信息与解决方法

_解决通过 TorBox、AllDebrid、Real-Debrid 或 Offcloud 发送种子时出现的错误信息，包括 API 密钥、套餐过期和任务失败，并说明何时可以改为直接下载。_

当 Debrid 服务停止或拒绝某个种子时显示的信息。每个被停止的任务都可以改为直接下载。这些信息以 TorBox 为例；你使用的服务会显示它自己的名称。

相关：[Debrid 服务](/maglev/docs/guides/debrid)

## 信息

### TorBox 已让你退出登录

请重新登录以继续。

代码：DEBRID_SIGN_IN

### TorBox 想要确认本次登录

打开 TorBox 发给你的邮件，然后重试。

代码：DEBRID_CONFIRM

### TorBox 已关闭此账号

请断开连接，或改为直接下载。

代码：DEBRID_ACCOUNT_CLOSED

### 你的 TorBox 套餐不允许此操作

请改为直接下载。

代码：DEBRID_PLAN

### 你的 TorBox 套餐无法在应用中使用

请直接下载，或改用付费的 TorBox 套餐。

代码：DEBRID_PLAN_NO_APPS

### 超出了你的 TorBox 套餐大小限制

此种子超过了你 TorBox 套餐的大小上限。请改为直接下载。

代码：DEBRID_TOO_LARGE

### 你的 TorBox 账号已满

所有活动下载都在使用中。等其中一个完成后再试。

代码：DEBRID_LIMIT

### 你已用完今天的 TorBox 下载额度

请稍后再试，或直接下载。

代码：DEBRID_QUOTA

### TorBox 没有响应

Maglev 会自动重试。

代码：DEBRID_UNAVAILABLE

### TorBox 无法获取此种子

可能没有人在分享它。

代码：DEBRID_FAILED

### TorBox 拒绝了此种子

请改为直接下载。

代码：DEBRID_REFUSED

### TorBox 不允许此网络

请关闭 VPN 或尝试其他网络。

代码：DEBRID_NETWORK_REFUSED

### 此种子已不在 TorBox 上

它已在那边被移除。

代码：DEBRID_GONE

### 此任务是用另一个 TorBox 账号发送的

请用你现在使用的账号重新发送。

代码：DEBRID_OTHER_ACCOUNT

### TorBox 出了问题

出了点问题。请重试，或直接下载。

代码：DEBRID_UNKNOWN
