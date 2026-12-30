# Maglev 设置完整参考

_Maglev for Android 全部 39 个设置界面与 245 个选项的完整索引，每项都配有通俗易懂的说明、默认值以及它实际控制的具体功能。_

使用 **设置**标签页顶部的搜索框，可以直接跳到 Maglev 中的任意选项并高亮显示。本页列出全部 39 个界面中的 245 个选项。

## About

| 选项 | 分区 | 说明 |
|---|---|---|
| Help and guides | General | 在浏览器中打开 Maglev 用户指南。 |
| Report a bug | General | 打开 GitHub 的错误报告表单，并预填应用版本和手机信息。方便时请附上调试日志或崩溃报告。 |
| Export debug log | General | 生成调试日志并打开分享面板；此前会警告日志可能包含文件名和网站地址。报告错误时使用，并只分享给你信任的人。 |
| Built by Kaos | General | 感谢开发者 Kaos，并在 GitHub 上打开 Maglev 源代码。 |
| Reddit community | General | 打开 Reddit 上的 Maglev 社区 r/MaglevDownloader。 |
| Support Maglev | General | 打开支持 Maglev 的方式：GitHub Sponsors、Ko-fi 和 UPI。如果你想帮助 Maglev 保持免费和无广告，可以使用它。 |
| Clear crash log | General | 从此手机中删除已保存的崩溃日志。仅在存在崩溃日志时显示。 |
| Website | General | 在浏览器中打开 Maglev 网站。仅在构建包含网站地址时显示。 |
| Privacy policy | General | 在浏览器中打开隐私政策。仅在构建包含隐私政策地址时显示。 |
| Open-source license | General | 显示 GPL-3.0 并打开许可证页面。 |
| Source code on GitHub | General | 在 GitHub 上打开 Maglev 源代码。 |
| Copy crash report | General | 复制崩溃报告，以便粘贴到错误报告中。仅在存在崩溃日志时显示。 |
| Clear slow start notes | General | 移除已记录的慢启动说明。 |
| Copy slow start report | General | 将慢启动报告复制到剪贴板，方便粘贴到错误报告中。 |

## Adding and finishing

| 选项 | 分区 | 说明 |
|---|---|---|
| Close when done | When downloads finish | 最后一个下载完成后关闭 Maglev。默认：关闭。 |
| Resume after restart | When downloads finish | 手机重启或 Maglev 更新后继续下载。默认：开启。 |
| Start shared links right away | Adding downloads | 立即开始分享的磁力链接、种子文件和文件链接中的所有文件，不显示卡片。默认：关闭。从文件管理器打开的种子文件仍会询问要哪些文件，网页仍会显示卡片。 |
| Ask about copied links | Adding downloads | 打开 Maglev 时询问是否下载剪贴板中的链接。默认：开启。Maglev 读取剪贴板时，Android 会显示提示。 |
| Parts per download | Link downloads | 全新安装时，Auto 会自动调整连接数。手动最多可选 32 个分段。更新后保留原设置，上限为 32。之前未设置则仍为 8。 |
| Video stream parts at once | Link downloads | 设置同时获取多少个视频流分块。默认：6。在快速连接下更多分块可能更快，但会占用更多内存。 |
| Retry failed downloads | Link downloads | 设置失败的链接下载在自动重试前等待多久，范围为 1 到 1440 分钟，或关闭。默认：5 分钟。只有因连接不良或服务器繁忙而失败的下载会重试。 |
| Retry with no limit | Link downloads | 失败下载在通常的三次尝试后继续以相同间隔重试，而不是停止。默认：关闭。仅在 Retry failed downloads 不为关闭时显示。 |

## Advanced network

| 选项 | 分区 | 说明 |
|---|---|---|
| Incoming port | Connection | Maglev 用于接收节点传入连接的端口，范围为 1024 到 65535。默认：6881。 |
| UPnP | Connection | 请求路由器自动打开传入端口。默认：开启。 |
| DHT | Connection | 通过分布式哈希表在没有追踪器的情况下查找节点。默认：开启。 |
| Local peer discovery | Connection | 在本地网络上查找同一其他节点。默认：开启。 |
| SOCKS5 proxy | Proxy | 通过 SOCKS5 代理发送节点和网页流量。默认：关闭。 |
| Host | Proxy | SOCKS5 代理的地址。默认：127.0.0.1。 |
| Port | Proxy | SOCKS5 代理监听的端口。默认：1080。 |
| Username | Proxy | 需要登录的代理的用户名。默认：无。 |
| Password | Proxy | 需要登录的代理的密码。默认：无。 |
| Encrypt peer connections | Encryption | 选择节点连接是尽可能加密、始终加密还是从不加密。默认：尽可能。 |
| Block bad addresses | IP blocklist | 阻止地址在你选择的黑名单文件中的节点。默认：关闭。 |

## Appearance

| 选项 | 分区 | 说明 |
|---|---|---|
| Mode | General | 设置应用外观：OLED、Dim、浅色或跟随系统。默认：OLED。选择跟随系统以匹配手机的深色或浅色设置。 |
| Accent | General | 选择按钮、活动状态和进度使用的高亮颜色。默认：Lime。 |
| Font | General | 选择界面字体样式：Clean、Retro 或 Mono。默认：Clean。选择后立即生效。 |
| Download page look | General | 选择下载页面为每个下载显示多少信息：紧凑或详细。默认：紧凑。详细会额外显示数据量、连接数和耗时。 |
| Transfer name lines | General | 设置长传输名称在卡片上最多显示几行，或选择完整名称以全部显示。默认：2。 |
| File name lines | General | 设置长文件名或文件夹名在种子的文件列表中最多显示几行，或选择完整名称以全部显示。默认：2。 |
| Speed totals | General | 在传输列表上方显示总下载和上传速度，并带有全部暂停。默认：关闭。 |
| Tabs | General | 选择标签栏中显示哪些标签页及其顺序；传输和设置始终显示。默认：隐藏订阅源。助手标签页仅在设置中开启助手时出现。 |
| Reorder tabs | General | 打开一个面板，可上下移动标签页来更改顺序。 |
| App icon | General | 选择 Maglev 在主屏幕上使用的启动器图标。默认：Teal。仅限 Android；更改会在离开 Maglev 后出现。 |
| Swipe to pause or remove | General | 允许向右滑动下载以暂停或继续，向左滑动以从列表中移除。默认：开启。从列表中移除下载会保留其文件。 |
| Vibration | General | 开启或关闭点按、下载开始和下载完成时的短振动。默认：开启。通知振动需在 Android 设置中设置。 |
| Show file type icons in Transfers | General | 在传输中为每个下载显示其文件类型图标。默认：开启。 |

## Assistant

| 选项 | 分区 | 说明 |
|---|---|---|
| Assistant | General | 添加助手标签页；关闭时标签页隐藏，也不会向任何地方发送内容。默认：关闭。 |
| Tokens used | General | 助手在此手机上发送和接收的令牌数，第二行显示输入和输出。仅在首次使用后显示。 |
| Show the usage notice again | General | 下次打开助手标签页时再次显示使用说明。仅在你已接受过一次说明后显示。 |
| Address | Provider | 运行你自己的 OpenAI 兼容服务器（如 Ollama）的电脑地址。仅对自定义服务商显示，此时私有地址允许使用 http。 |
| Use another provider or paste a key | Provider | 打开服务商表单，可从中选择服务商、粘贴 API 密钥、选择模型并进行测试。密钥保存在安全存储中。 |

## Auto-download

| 选项 | 分区 | 说明 |
|---|---|---|
| Download new items automatically | General | 在后台检查你的订阅源并添加匹配的种子。默认：关闭。 |
| Check every | General | 开启自动下载时后台检查的频率。默认：30 分钟。 |
| Add rule | Rules | 打开规则编辑器，选择下载哪些新的订阅源条目以及来自哪些订阅源。 |
| Check now | Status | 立即执行一次订阅源检查，而不是等待下一次；上方状态会显示检查结果。 |
| Open Feeds | Rules | 打开订阅源标签页，你可以在那里关注订阅源；在关注一个之前，它会取代添加规则。 |
| Skip episodes I already have | Rules | 每集只添加一次，即使出现该集的其他画质；关闭时会添加每个匹配条目。默认：开启。 |
| Start paused | Rules | 添加的种子会等待你继续。默认：关闭。 |
| Rule is on | Rules | 此规则是否运行；关闭后规则保留在列表中，但不会添加任何内容。默认：开启。 |

## Backup and restore

| 选项 | 分区 | 说明 |
|---|---|---|
| Export backup | General | 将设置、书签、列表、种子和下载保存到一个备份文件，不包含密码、API 密钥或令牌。在更换手机前或按喜好设置完成后使用。 |
| Restore from backup | General | 打开备份文件并显示其中内容，方便你选择要恢复的部分。 |
| Settings | What to restore | 恢复你的设置、浏览器偏好、书签以及更新和列表选择。确认后会替换此手机上的设置。 |
| Search sources | What to restore | 恢复你的搜索来源以及它们的开关状态。 |
| Feeds, rules and watched titles | What to restore | 恢复你的订阅源、自动下载规则和关注的标题。 |
| Schedule | What to restore | 恢复你的计划下载及其规则。 |
| Assistant | What to restore | 恢复你的助手偏好设置。 |
| Torrents | What to restore | 再次添加备份中的种子，状态为暂停。文件不包含在备份中，因此 Maglev 会先检查已保存的文件夹。 |
| Downloads | What to restore | 再次添加备份中的下载，状态为暂停。文件不包含在备份中，因此 Maglev 会先检查已保存的文件夹。 |
| Include stats | General | 将下载统计加入备份，其中包含你下载内容的名称及其来源网站。默认：关闭。 |
| Stats | What to restore | 恢复备份文件中保存的统计。仅在文件包含统计时显示。 |

## Browser

| 选项 | 分区 | 说明 |
|---|---|---|
| Bookmarks | Your pages | 打开已保存的页面，可搜索、重命名或移除。 |
| Import bookmarks | Your pages | 从 HTML 文件或 Safari ZIP 中添加书签。 |
| Export bookmarks | Your pages | 将书签保存为其他浏览器可导入的 HTML 文件。 |
| History | Your pages | 打开访问过的页面，按日期分组。 |
| General | Browsing | 打开浏览器通用设置：搜索引擎、文字大小、页面、链接和标签页。 |
| Start page | Browsing | 打开起始页设置，用于管理常访问的网站和书签。 |
| Privacy and site data | Privacy and safety | 打开无痕浏览、历史记录、Cookie 和清除数据设置。 |
| Ads and pop-ups | Privacy and safety | 打开广告拦截、过滤列表、允许的网站和弹窗设置。 |
| Found files and security | More | 打开已找到文件和安全的开关。 |

## Browser · Ads and pop-ups

| 选项 | 分区 | 说明 |
|---|---|---|
| Ad blocking | Ads | 拦截你打开的页面上的广告和追踪器。默认：开启。仅在网站在开启拦截时无法正常使用时关闭。 |
| Allowed sites | Ads | 在这些网站上拦截已关闭，因此它们的广告和追踪器会加载。在此移除网站即可重新对其拦截。 |
| Ask me | Pop-ups and redirects | 弹窗打开前用卡片询问；这是默认值。 |
| Always block | Pop-ups and redirects | 不经询问直接拦截弹窗和重定向。 |
| Always allow | Pop-ups and redirects | 允许弹窗在新标签页中打开，无需询问。 |
| Sites with their own setting | Pop-ups and redirects | 所有你为其单独设置弹窗或重定向规则的网站。 |
| Filter lists | Ads | 打开决定拦截内容的列表，每个列表都有开关。打开它可开启或关闭列表，或更新它们。 |
| Blocked pop-ups | Pop-ups and redirects | 列出每个网站被拦截的弹窗，你可以在那里解除拦截或改为允许。 |

## Browser · Allowed sites

| 选项 | 分区 | 说明 |
|---|---|---|
| Search sites | General | 输入地址的一部分时筛选允许的网站。 |
| Blocking on this site | General | 这些网站的“在此网站上拦截”已关闭，因此广告会加载。从页面 ⋮ 菜单中为网站关闭它，并在此移除即可重新对其拦截。 |

## Browser · Blocked pop-ups

| 选项 | 分区 | 说明 |
|---|---|---|
| Search sites | General | 按网站或按被拦截链接的地址筛选已拦截弹窗列表。 |

## Browser · Filter lists

| 选项 | 分区 | 说明 |
|---|---|---|
| EasyList | Built in | 拦截大多数网站上的广告。默认：开启。 |
| uBlock Origin filters | Built in | 拦截 EasyList 遗漏的更多广告和弹窗。默认：开启。 |
| EasyPrivacy | Built in | 拦截跨网站跟踪你的追踪器。默认：开启。 |
| uBlock Origin privacy | Built in | 拦截更多追踪器，包括添加到链接中的跟踪。默认：开启。 |
| uBlock Origin badware | Built in | 拦截以诈骗和恶意软件著称的网站。默认：开启。 |
| uBlock Origin unbreak | Built in | 放行网站需要的资源，让页面继续正常工作。默认：开启。 |
| uBlock Origin quick fixes | Built in | 为被其他列表破坏的网站应用当天修复。默认：开启。 |
| Adblock Warning Removal List | Built in | 关闭某些网站显示的“请关闭广告拦截器”遮挡层。默认：开启。 |
| Maglev fixes | Built in | 捕捉其他列表遗漏的登录弹窗和“在应用中打开”横幅。默认：开启。 |
| HaGeZi Pro: trackers and telemetry | Built in | 拦截 DNS 拦截器能捕捉的跟踪、遥测和广告服务器。默认：关闭。如果你希望在内置列表之外获得额外覆盖，可开启。 |
| StevenBlack hosts | Built in | 添加一份大型的广告和恶意软件地址 hosts 列表。默认：关闭。如果你希望在内置列表之外获得额外覆盖，可开启。 |
| Malware | Malware | uBlock Origin 列表中的恶意软件分组，用于传播诈骗、网络钓鱼和恶意下载的网站。 |
| Multipurpose | Multipurpose | 拦截广告和跟踪服务器的通用 hosts 列表分组。 |
| Annoyances | Annoyances | 隐藏 Cookie 提示、社交组件和弹窗遮罩的列表分组。 |
| Regions | Regions | 显示面向语言和国家的列表，以及其中有多少已开启。 |
| Add list address | Built in | 从 https 地址添加你自己的 hosts 或过滤列表。适用于网站或朋友以链接形式提供给你的列表。 |
| Update now | General | 下载每个已开启列表的最新版本。列表看起来过期或拦截遗漏时可点按。 |

## Browser · Found files and security

| 选项 | 分区 | 说明 |
|---|---|---|
| Hide small files in Find videos | Found files | 在已找到文件列表中隐藏小于 1 MB 的视频和音频，以及小于 50 KB 的图片。默认：开启。 |
| Name found files after the page | Found files | 当网站给出的文件名没有意义时，以页面标题命名找到的文件。默认：开启。 |
| Show Found button | Found files | 在网页上显示 Found 按钮。长按并拖动可移动它；页面的 ⋮ 菜单中也始终有“Found”。默认：开启。 |
| Use https when possible | Security | 先尝试页面的安全 https 地址，再尝试普通 http 地址。默认：开启。 |

## Browser · General

| 选项 | 分区 | 说明 |
|---|---|---|
| DuckDuckGo | Search engine | 默认搜索引擎：输入词语而非地址时使用 DuckDuckGo 搜索。 |
| Add search engine | Search engine | 最多添加八个自己的搜索引擎，在搜索词位置使用 %s。适用于列表中不含的 SearXNG 或 Kagi 等引擎。 |
| Google | Search engine | 输入词语而非地址时使用 Google 搜索。 |
| Bing | Search engine | 输入词语而非地址时使用 Bing 搜索。 |
| Brave | Search engine | 输入词语而非地址时使用 Brave 搜索。 |
| Open links from other apps | Links from other apps | 让 Maglev 成为打开其他应用链接时的默认浏览器。默认：开启。关闭后可让 Android 使用其他浏览器或每次询问你。 |
| Desktop site by default | Pages | 默认向网站请求桌面版。默认：关闭。 |
| Text size | Text size | 设置页面文字大小，范围为 50% 到 200%。默认：100%。小页面文字难以阅读时可调高。 |
| Open links in this group | Tabs | 将标签页打开的链接放入该标签页所在的分组。默认：关闭。如果你使用标签页分组，可开启。 |
| Dark pages | Pages | 在 Maglev 使用深色外观时，让只有浅色外观的页面变暗。默认：开启。 |

## Browser · Privacy and site data

| 选项 | 分区 | 说明 |
|---|---|---|
| Clear browsing data | Cookies and site data | 清除历史记录、Cookie、网站数据和缓存页面，每项都有独立复选框。想要退出网站登录或释放空间时使用。 |
| Private browsing | History | 不保留历史记录或打开的标签页，并在你离开浏览器时清除 Cookie 和缓存页面。默认：关闭。用于不想留下记录的浏览。 |
| Keep pop-up and ad choices from private tabs | History | 在无痕浏览结束后保留你在无痕标签页中做出的弹窗和广告选择。默认：关闭。如果你希望这些选择继续生效，可开启。 |
| Save history | History | 在此手机上保留你打开的页面。默认：开启。 |
| Suggest from history | History | 输入时在地址栏下方显示匹配的历史页面。默认：开启。 |
| Clear history when Maglev closes | History | 在 Maglev 关闭时清除历史记录，并在下次启动时再次清除。默认：关闭。 |
| Clear history | History | 移除你选择的时间范围内的已保存历史记录，从最近一小时到全部时间。 |
| Block cookies from other sites | Cookies and site data | 拒绝地址栏中网站以外的网站设置的 Cookie。默认：开启。 |
| Ask sites not to sell or share my data | Cookies and site data | 发送全球隐私控制（Global Privacy Control）信号，要求网站不要出售或共享你的数据。默认：开启。 |

## Browser · Sites with their own setting

| 选项 | 分区 | 说明 |
|---|---|---|
| Block automatic redirects | General | 阻止此网站自行将你跳转到另一个网站。默认：关闭。对于总是跳转的网站可开启。 |
| Add destination | General | 添加此网站可以自行重定向到的地址。 |
| Pop-ups | General | 为此网站选择弹窗行为：浏览器默认、始终允许或始终拦截。默认：使用浏览器默认。 |
| Add site | General | 输入地址后打开网站的单独设置。当某个网站需要自己的弹窗或重定向规则时使用。 |
| Search sites | General | 输入地址的一部分时筛选网站列表。 |

## Browser · Start page

| 选项 | 分区 | 说明 |
|---|---|---|
| Show often visited sites | On a blank tab | 在空白标签页上显示从历史记录中整理出的常访问网站。默认：开启。 |
| Show bookmarks | On a blank tab | 在空白标签页上以磁贴形式显示你的书签。默认：开启。 |

## Debrid services

| 选项 | 分区 | 说明 |
|---|---|---|
| Debrid services | General | 连接付费 Debrid 服务，让它在自己的服务器上下载种子，再通过直接链接把文件发送给你。没有它，Maglev 也能照常工作。 |
| Use debrid | General | 添加种子时显示“直接”或“Debrid”选择。默认：关闭。 |
| TorBox | Services | 打开 TorBox 面板，可用代码登录或粘贴 API 密钥，也可以断开连接。免费套餐无法在应用中使用，因此需要付费套餐。 |
| AllDebrid | Services | 打开 AllDebrid 面板，可用 PIN 登录或粘贴 API 密钥，也可以断开连接。它是实验性功能，需要付费套餐。 |
| Real-Debrid | Services | 打开 Real-Debrid 面板，可用代码登录或粘贴 API 令牌，也可以断开连接。它是实验性功能，需要付费套餐。 |
| Offcloud | Services | 打开 Offcloud 面板，可粘贴 API 密钥并断开连接。它是实验性功能，需要付费套餐。 |
| Default for new torrents | Adding torrents | 设置添加种子时初始选中的方式：直接或某个已连接的服务。默认：直接。 |
| If the service doesn't have it | Adding torrents | 选择服务尚未缓存种子时的行为：询问、在那里获取，或直接下载。默认：询问。 |
| Remove from the service after download | Adding torrents | 文件到达手机后从你的 Debrid 账号中移除种子，从而释放空间。默认：开启。 |

## Languages

| 选项 | 分区 | 说明 |
|---|---|---|
| Your languages | Your languages | Maglev 尝试的语言，按先后顺序排列，带有用于重新排序的箭头和用于移除的关闭按钮。默认：空，跟随手机设置。 |
| All languages | All languages | 搜索所有语言，点按即可添加到你的列表。 |

## Licenses

| 选项 | 分区 | 说明 |
|---|---|---|
| Read the license | General | 在 GitHub 上打开 Maglev 使用的 GNU 通用公共许可证 v3.0 全文。 |
| Built with | General | Maglev 使用的开源项目及其各自许可证；点按可打开项目页面。 |

## Network

| 选项 | 分区 | 说明 |
|---|---|---|
| Wi-Fi only | General | 在移动数据下暂停下载。默认：关闭。 |
| Share on mobile data | General | 允许已完成的种子继续通过移动数据上传；关闭时，分享会等待 Wi-Fi。默认：关闭。 |
| Only download over a VPN | General | 未连接 VPN 时暂停下载。默认：关闭。 |
| Advanced | General | 打开高级网络设置，包括端口、查找节点、代理、加密和 IP 黑名单。 |

## Notifications

| 选项 | 分区 | 说明 |
|---|---|---|
| Finished-download alerts | General | 打开 Android 的下载完成提醒设置，可在其中选择提示音和横幅。 |
| Live progress in status bar | General | 在 Android 16 及更高版本上于屏幕顶部显示下载进度。此行会打开 Android 针对 Maglev 的实时更新设置。 |
| How downloads look in notifications | General | 选择所有下载共用一个摘要通知，还是每个下载各有一个通知（最多五个）。默认：一个摘要。 |
| Own notification for big downloads | General | 在使用摘要通知时，为超过 1 GB 的下载提供独立通知。默认：关闭。仅在下载使用一个摘要时显示。 |

## OpenSubtitles

| 选项 | 分区 | 说明 |
|---|---|---|
| Use OpenSubtitles | General | 按文件指纹和标题搜索 OpenSubtitles。默认：在添加 API 密钥前关闭。 |
| Use for automatic subtitles | Today's allowance | 允许为新视频进行的自动字幕搜索使用你的 OpenSubtitles 下载额度，上限为你的每日限额。默认：关闭。 |

## Power

| 选项 | 分区 | 说明 |
|---|---|---|
| Charging only | General | 仅在手机接通电源时下载。默认：关闭。 |
| Pause below | General | 电量低于此水平时暂停下载。默认：20%。设为关闭可让下载在任何电量下运行。 |

## Release notes

| 选项 | 分区 | 说明 |
|---|---|---|
| Release notes | General | 已安装版本的发布说明，每个标题一张卡片。更新后打开可查看更改内容。 |

## Scheduling

| 选项 | 分区 | 说明 |
|---|---|---|
| Use a schedule | General | 开启计划任务，让你的规则在设定时间暂停或降低下载速度。默认：关闭。下方一行显示当前活动规则或下次切换的时间。 |
| Only download at night | General | 添加一条规则，在 07:00 至 01:00 期间暂停下载，因此只能在 01:00 至 07:00 之间运行。该规则存在后按钮会消失。 |
| Add rule | Rules | 打开新规则，选择日期、时间，以及是暂停下载还是限制速度。面板初始为每天 09:00 至 17:00 暂停；保存前可任意更改。 |

## Search sources

| 选项 | 分区 | 说明 |
|---|---|---|
| Show adult sources | What sources to show | 在关闭状态下列出成人来源，方便你开启；关闭此项会关闭所有成人来源并移除“成人”分类。默认：关闭。 |
| Include adult results in All | What sources to show | 成人来源开启时，将它们的结果也混入“全部”；关闭则只显示在“成人”分类下。默认：关闭。 |
| Warn about risky sources | What sources to show | 标记来自以虚假或有害上传著称的来源的结果。默认：开启。 |
| Clear robot-check passes | What sources to show | 忘记为各网站保存的机器人验证通过记录，以便再次询问。仅在你通过一次验证后显示。 |
| Wait for slow sources | How search behaves | Maglev 在一次搜索中等待慢速来源多久后放弃它。默认：8 秒。 |
| Results per source | How search behaves | 一次搜索中每个来源最多取用的结果数量。默认：50。 |
| Trusted uploaders only | How search behaves | 隐藏 Pirate Bay 上普通成员的上传。默认：开启。 |
| Hide dead torrents | How search behaves | 不显示无人分享的结果。默认：开启。 |
| Show sources for | Show sources for | 将开启和关闭列表筛选为某一类内容（如电影或电视剧）的来源。默认：全部。 |
| Result name lines | Results | 在搜索中长结果名称最多显示几行；完整名称会全部显示。默认：2 行。 |
| Connect Jackett or Prowlarr | Your own indexer | 将你已运行的 Jackett 或 Prowlarr 服务器添加为 Torznab 来源，以便搜索它支持的追踪器（包括私有追踪器）。 |

## Settings

| 选项 | 分区 | 说明 |
|---|---|---|
| Stop Maglev | General | 在你确认后停止所有下载并关闭 Maglev。下载会保持停止，直到你再次打开 Maglev。 |

## Sites that use your account

| 选项 | 分区 | 说明 |
|---|---|---|
| Add a site | General | 添加一个 Maglev 可在下载时使用其登录状态的网站；输入类似 youtube.com 的地址。 |
| Use a cookies file | General | 展开 cookies 文件导入：在电脑上导出 cookies.txt，发送到手机并在此导入，适用于无法在 Maglev 浏览器中登录的网站。该文件加密保存在此手机上，绝不会包含在备份中。 |

## Speed and sharing

| 选项 | 分区 | 说明 |
|---|---|---|
| Boost mode | Boost | 同时使用 Wi-Fi 和移动数据来加速下载。默认：关闭。它会消耗更多电量和移动数据，并在达到限额、漫游或开启 VPN 时停止。 |
| Mobile data limit | Boost mode | 设置 Boost 模式在停止前最多可使用多少移动数据。默认：1 GB。可选 50 MB 到 1 TB，或关闭限额变为不限。 |
| Count data used | Boost mode | 选择移动数据限额按天还是按月计算。默认：每天。仅在设置了限额时显示。 |
| Month starts on | Boost mode | 设置套餐每月的续订日期，使每月计数在该日重置。默认：1 日。仅在限额按月计算时显示。 |
| Only while charging | Boost mode | 手机未充电时暂停 Boost 模式。默认：关闭。 |
| Download limit | Speed | 限制下载速度，或设为不限。默认：不限。 |
| Upload limit | Speed | 限制用于分享的上传速度，或设为不限。默认：不限。 |
| Connections per torrent | Speed | 设置一个种子最多可使用多少个节点连接。默认：60。输入 10 到 500 的整数。 |
| Active downloads | Queue | 设置同时下载的种子数量；多出的种子会在队列中等待。默认：3。输入 1 到 100 的数字。 |
| Stop a stuck torrent after | Queue | 在找不到用户达到此时间后停止种子并释放其在队列中的位置。默认：10 分钟。选择“从不”可不限时间等待。 |
| Sharing at once | Queue | 设置同时分享的已完成种子数量。默认：3。输入 1 到 100 的数字。 |
| Stop when done | Queue | 完成后停止种子而不分享。默认：关闭。在各自选项中设为继续分享的种子仍受下面两个限制约束。 |
| Share until I have uploaded this many times the size | Queue | 在上传量达到种子大小的此倍数后停止分享。默认：×1.5。不限会关闭分享率限制，1 表示一份完整副本。 |
| Share for at most | Queue | 在此时长后停止分享种子。默认：6 小时。不限会关闭时间限制。 |

## Stats

| 选项 | 分区 | 说明 |
|---|---|---|
| Stats | App | 打开统计：按周、月、年或全部时间查看你下载了什么，分为概览、货流、已保存、速度、拦截和纪录。 |
| Forget Stats history | App | 从统计中移除所有已记录的下载、每日和每月数据；你下载的文件会保留。无法撤销。 |
| Year in review | App | 年度回顾卡片，在 12 月 1 日至 1 月 31 日期间提供，可选择其显示内容并分享。该年至少需要一次已完成的下载。 |
| Share year card | App | 在选择显示内容后，通过 Android 分享面板将年度卡片作为图片分享。 |
| Keep stats | App | 继续在此手机上的统计中记录新的下载；关闭后停止记录新内容，已保存的内容会保留直到你清除。默认：开启。 |

## Storage

| 选项 | 分区 | 说明 |
|---|---|---|
| Download folder | General | 显示已完成下载的保存位置。默认：Download/Maglev。 |
| Change folder | General | 打开 Android 文件夹选择器以选择其他下载文件夹。新下载会保存到那里；已保存的文件留在原处。 |
| Use default folder | General | 切换回默认下载文件夹。仅在你选择了自定义文件夹时显示。 |
| Sort by type | General | 将新下载放入对应的类型文件夹，例如 Videos 或 Music。默认：开启。 |
| Type folders | Type folders | 可重命名每种类型保存到的文件夹：Videos、Music、Documents、Archives、Apps、Images 和 Other。关闭“按类型排序”时这些行会被禁用。 |
| Saved folders | General | 你为单次下载选择的文件夹，保留在“保存到”卡片中备用。移除一个文件夹会将其文件留在原处。可重新选择或清空列表。 |
| Hide from gallery | General | 让 Maglev 的下载不出现在手机的相册和视频应用中。默认：关闭。 |

## Storage · Saved folders

| 选项 | 分区 | 说明 |
|---|---|---|
| Clear all | General | 在你确认后清空已保存的文件夹列表。你的文件会留在原处。 |

## Subtitle sources

| 选项 | 分区 | 说明 |
|---|---|---|
| Subtitle sources | General | 每个字幕来源及其开关、它能找到的语言，以及 Maglev 将其关闭时的说明。 |

## Subtitles

| 选项 | 分区 | 说明 |
|---|---|---|
| Subtitles | General | 在视频上显示“查找字幕”；关闭后下方所有选项变暗并停止查找。默认：开启。 |
| Get subtitles for new videos | General | 在 Maglev 打开期间为新添加的视频获取你所用语言的字幕；开启时会先询问，因为视频名称会发送给你的来源。默认：关闭。 |
| Languages | Looking for | Maglev 按顺序查找的语言，在语言界面中管理。默认：空，跟随手机设置。 |
| Hearing impaired | Looking for | 选择如何处理描述声音的字幕：与其他字幕一起显示、优先显示或避免显示。默认：两者都显示。 |
| Subtitle sources | Where from | 打开字幕来源列表，可在其中单独开启或关闭每个来源。 |
| OpenSubtitles | Where from | 打开 OpenSubtitles，可添加 API 密钥并登录以提高每日下载限额。 |
| Subtitle privacy | General | 说明字幕查找会把视频的文件名和文件指纹发送给你使用的来源；在你点按“查找字幕”前不会发送任何内容。 |

## Tips

| 选项 | 分区 | 说明 |
|---|---|---|
| Tips | App | 打开提示卡片集：按主题排列的简短操作卡片，一次一张，并记住你停下的位置。 |

## Updates

| 选项 | 分区 | 说明 |
|---|---|---|
| App version | App | 显示此手机上 Maglev 的版本，当已知有更新版本时显示“有可用更新”徽标。 |
| Check for updates | App | 立即在 GitHub 上检查是否有更新版本，并在该行下方显示结果。不想等待每日检查时使用。 |
| When an update is found | App | 选择发现新版本时的行为：通知你、在 Wi-Fi 下载后询问，或自动安装。默认：在 Wi-Fi 下载后询问。 |
| Check for updates another way | App | 当常规的签名检查失败时，直接检查 GitHub 的发布列表。仅在常规检查失败时使用；Maglev 会先询问，并且不记住找到的任何内容。 |
| Check automatically | App | 每天一次向 GitHub 询问最新版本。默认：开启。 |
| Update lists automatically | Lists | 每天更新过滤列表、搜索来源和追踪器一次。默认：开启。 |
| Filter lists | Lists | 显示广告和追踪器过滤列表上次更新的时间，并带有“立即检查”按钮。广告漏过或页面看起来出错时点按检查。 |
| Search sources and trackers | Lists | 显示搜索来源和追踪器列表上次更新的时间，并带有“立即检查”按钮。搜索遗漏来源或种子找不到节点时点按检查。 |
| Show new features after updates | App | 更新后显示一张关于新功能的简短卡片。默认：开启。 |

## Video sites

| 选项 | 分区 | 说明 |
|---|---|---|
| Update automatically | Video support | 每天一次在 Wi-Fi 下于后台更新视频网站读取器。默认：开启。读取器过旧时某些网站会失效。 |
| Update on mobile data | Video support | 允许每日读取器更新除 Wi-Fi 外也使用移动数据。默认：关闭。保持关闭可让更新仅使用 Wi-Fi。 |
| Video reader | Video support | 显示读取器的版本和上次检查时间，并带有“立即检查”以更新它。下方一行会说明上次检查未更新的原因。 |
| When you share a link | General | 选择分享视频链接时的行为：显示卡片或立即下载。默认：显示卡片。当视频画质设为“每次询问”时，视频链接仍会打开卡片。 |
| Save as | General | 选择视频链接保存为视频还是音频。默认：视频。音乐网站的链接始终以音频开始。 |
| Audio quality | General | 设置 Maglev 选取的最高音频比特率；最佳和最小位于两端。默认：最佳。 |
| Audio format | General | 设置音频保存的格式：最佳质量、原始、Opus、M4A 或 MP3。默认：最佳质量。 |
| MP3 bitrate | General | 设置 MP3 保存时的比特率，或选择可变以随声音自适应。默认：可变。仅在音频格式为 MP3 时显示。 |
| Lyrics | General | 在能找到时，将歌词保存在音频文件旁并写入文件中。默认：开启。网站没有歌词时，歌曲名称、歌手、专辑和时长会发送给 LRCLIB，但绝不用于私密视频。 |
| Video quality | General | 设置 Maglev 选取的最大视频高度，或选择“每次询问”。默认：1080p。Maglev 会取此高度或低于它的最接近值；绝不会自动为你选择 HDR 版本。 |
| Sound language | General | 为有多个音轨的视频选择音轨：原始语言或手机语言。默认：原始语言。如果没有你语言的音轨，会得到原始音轨。 |
| Save extras in the video | General | 将标题、频道、日期、封面、章节和所选字幕放入保存的视频中。默认：开启。字幕仍会另存为独立文件。 |
| Playlists get their own folder | General | 将播放列表或专辑保存到以其命名的文件夹中。默认：开启。 |
| Number files in playlist order | General | 让每个文件以其在播放列表中的位置开头，例如 01 - Title。默认：开启。 |
| Sites that use your account | General | 打开你已登录的网站，以便 Maglev 在视频需要时使用你的账号。 |
| Video sites | General | 来自视频和音乐网站的链接的默认值，从分享和画质到播放列表和读取器。 |

## Watches

| 选项 | 分区 | 说明 |
|---|---|---|
| Download from risky sources | General | 允许关注项的通知为仅列出在风险来源中的新副本提供“下载”。关闭时会改为打开搜索，该副本会带有其警告；除非“对高风险来源发出警告”已开启，否则此开关保持禁用。 |
| Use mobile data | General | 允许此关注项通过移动数据检查；关闭表示仅使用 Wi-Fi。默认：关闭。 |
| Check every | General | 此关注项检查该标题新副本的频率。默认：6 小时。 |
| Watches | General | 你的关注项，每个都带有筛选条件、上次检查时间和最新副本，以及暂停和删除。在搜索中搜索标题并点按“关注”即可添加。 |
