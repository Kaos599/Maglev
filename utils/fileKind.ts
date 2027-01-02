import { canInstallApks } from './installFlag.ts';
import { transfersCopy } from '../constants/transfersCopy.ts';
import type { PixelIconName } from '../components/PixelIcon';
import { FILE_RULES, type FileKind } from '../constants/fileRegistry.ts';
export type { FileKind } from '../constants/fileRegistry.ts';

const BY_EXT = new Map<string, FileKind>();
for (const { extensions, saved } of FILE_RULES) for (const ext of extensions) BY_EXT.set(ext, saved);

/** Maps a file path to a coarse kind by its extension. Unknown extensions are 'other'. */
export function fileKind(path: string): FileKind {
  const m = /\.([A-Za-z0-9]+)$/.exec(path);
  return (m && BY_EXT.get(m[1].toLowerCase())) || 'other';
}

/** True for a file the system installer takes. Bundles (xapk, apks, aab) need other tools, so only .apk. */
export function isApk(path: string): boolean {
  return /\.apk$/i.test(path);
}

/** The system installer can take this APK in a build that allows installs. */
export function opensInstaller(path: string): boolean {
  return isApk(path) && canInstallApks();
}

/** The Open button's word: Install for an APK when this build may install, Open for everything else. */
export function openLabel(path: string): 'Install' | 'Open' {
  return opensInstaller(path) ? transfersCopy.actions.install : transfersCopy.actions.open;
}

const GLYPH: Record<FileKind, PixelIconName> = {
  video: 'file-video',
  audio: 'file-audio',
  image: 'file-image',
  archive: 'file-archive',
  doc: 'file-doc',
  app: 'file-app',
  disc: 'file-disc',
  other: 'file',
};

/** Pixel glyph name for a file path (S9.4). */
export function fileGlyph(path: string): PixelIconName {
  return GLYPH[fileKind(path)];
}
