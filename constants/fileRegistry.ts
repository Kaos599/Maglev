/** Run node scripts/gen-file-registry.js after edits to refresh Android and its injected page scan. */
export type FileKind = 'video' | 'audio' | 'image' | 'archive' | 'doc' | 'app' | 'disc' | 'other';

interface FileRule {
  extensions: readonly string[];
  saved: FileKind;
  /** A null category keeps an extension local to saved files. */
  browser: 'video' | 'audio' | 'image' | 'document' | 'other' | 'hls' | 'dash' | null;
  /** An ordinary hyperlink is sufficient evidence. Images and transport segments need their own checks. */
  anchor: boolean;
  installer?: boolean;
  subtitle?: boolean;
}

export const FILE_RULES: readonly FileRule[] = [
  { extensions: ['mp4', 'm4v', 'webm', 'mkv', 'mov', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', 'ogv', '3gp', 'm2ts', 'mxf', 'vob'], saved: 'video', browser: 'video', anchor: true },
  { extensions: ['ts'], saved: 'video', browser: 'video', anchor: false },
  { extensions: ['mp3', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'wav', 'wma', 'm4b', 'aiff', 'ape', 'caf', 'mka', 'wv'], saved: 'audio', browser: 'audio', anchor: true },
  { extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'svg', 'heic'], saved: 'image', browser: 'image', anchor: false },
  { extensions: ['m3u8'], saved: 'other', browser: 'hls', anchor: true },
  { extensions: ['mpd'], saved: 'other', browser: 'dash', anchor: true },
  {
    extensions: ['pdf', 'epub', 'mobi', 'djvu', 'azw3', 'cbz', 'cbr', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
      'odt', 'ods', 'odp', 'txt', 'rtf', 'csv', 'md', 'nfo', 'fb2', 'xlsm', 'ppsx'],
    saved: 'doc', browser: 'document', anchor: true,
  },
  {
    extensions: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'zst', 'lz', 'lz4', 'cab', 'bz', 'gzip', 'lzma', 'zipx'],
    saved: 'archive', browser: 'other', anchor: true,
  },
  { extensions: ['srt', 'vtt', 'ttml', 'dfxp', 'ass', 'ssa', 'sub'], saved: 'doc', browser: 'other', anchor: true, subtitle: true },
  { extensions: ['torrent'], saved: 'other', browser: 'other', anchor: true },
  { extensions: ['apk'], saved: 'app', browser: 'other', anchor: true, installer: true },
  { extensions: ['exe', 'msi', 'msix', 'appx', 'dmg', 'pkg', 'deb', 'rpm', 'flatpak', 'ipa', 'bat', 'cmd', 'scr'], saved: 'other', browser: 'other', anchor: true, installer: true },
  { extensions: ['xapk', 'aab', 'apkm', 'apks'], saved: 'app', browser: 'other', anchor: true, installer: true },
  { extensions: ['iso'], saved: 'disc', browser: 'other', anchor: true },
  { extensions: ['gguf', 'parquet', 'stl', '3mf'], saved: 'other', browser: 'other', anchor: true },
  { extensions: ['img', 'bin', 'cue'], saved: 'disc', browser: null, anchor: false },
];

/** Extension groups used by the browser when MIME and name evidence arrive separately. */
function extensionsWhere(matches: (rule: FileRule) => boolean): ReadonlySet<string> {
  return new Set(FILE_RULES.filter(matches).flatMap(rule => rule.extensions));
}

export const INSTALLER_EXT = extensionsWhere(rule => !!rule.installer);
export const ARCHIVE_EXT = extensionsWhere(rule => rule.saved === 'archive');
export const SUBTITLE_EXT = extensionsWhere(rule => !!rule.subtitle);
