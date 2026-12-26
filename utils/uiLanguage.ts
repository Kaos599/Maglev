/** Translate only interface labels. File names, URLs and user-entered values stay verbatim. */
const zhCN = new Map<string, string>([
  ['Transfers', '传输'], ['Search', '搜索'], ['Feeds', '订阅'], ['Settings', '设置'], ['SETTINGS', '设置'],
  ['Assistant', '助手'], ['Browser', '浏览器'], ['Language', '语言'], ['Appearance', '外观'],
  ['App', '应用'], ['General', '常规'], ['Finding things', '查找内容'], ['Network and power', '网络与电源'],
  ['About', '关于'], ['Updates', '更新'], ['Notifications', '通知'], ['Backup and restore', '备份与恢复'],
  ['Search sources', '搜索源'], ['Auto-download', '自动下载'], ['Subtitles', '字幕'], ['Storage', '存储'],
  ['Adding and finishing', '添加与完成'], ['Speed and sharing', '速度与分享'], ['Video sites', '视频网站'],
  ['Scheduling', '定时任务'], ['Network', '网络'], ['Power', '电源'], ['Stats', '统计'], ['Tips', '使用技巧'],
  ['Search settings', '搜索设置'], ['Mode', '模式'], ['Accent', '强调色'], ['Font style', '字体样式'],
  ['System', '跟随系统'], ['Light', '浅色'], ['Dim', '深色'], ['Transfer name lines', '传输名称行数'],
  ['File name lines', '文件名行数'], ['Download page look', '下载页面布局'], ['Speed totals', '总速度'],
  ['Swipe to pause or remove', '滑动暂停或移除'], ['Vibration', '振动'], ['Show file type icons in Transfers', '在传输列表显示文件类型图标'],
  ['All', '全部'], ['Downloading', '下载中'], ['Seeding', '做种中'], ['Paused', '已暂停'], ['Done', '完成'],
  ['Errors', '错误'], ['Filter', '筛选'], ['Filter by name', '按名称筛选'], ['Filter transfers by name', '按名称筛选传输'],
  ['Add download', '添加下载'], ['Add torrent', '添加种子'], ['Download options', '下载选项'],
  ['Video', '视频'], ['Audio', '音频'], ['Audio only', '仅音频'], ['File name', '文件名'], ['Save to', '保存到'],
  ['Audio language', '音频语言'], ['Sound language', '音轨语言'], ['Sound quality', '音质'], ['Save subtitles', '保存字幕'],
  ['Languages', '语言'], ['Quality', '清晰度'], ['Video quality', '视频清晰度'], ['Audio quality', '音质'],
  ['Download', '下载'], ['Add to queue', '加入队列'], ['Open', '打开'], ['Open folder', '打开文件夹'],
  ['Pause', '暂停'], ['Resume', '继续'], ['Pause all', '全部暂停'], ['Resume all', '全部继续'],
  ['Clear finished', '清除已完成项'], ['Select', '选择'], ['Select all', '全选'], ['Start', '开始'],
  ['Stop', '停止'], ['Retry', '重试'], ['Try again', '重试'], ['Close', '关闭'], ['Cancel', '取消'],
  ['Save', '保存'], ['Remove', '移除'], ['Delete', '删除'], ['Share', '分享'], ['Copy', '复制'],
  ['Edit', '编辑'], ['Next', '下一步'], ['Back', '返回'], ['Continue', '继续'], ['OK', '确定'],
]);

export const english = (label: string) => label;
export const simplifiedChinese = (label: string) => zhCN.get(label) ?? label;
