/**
 * Launcher icons the user can pick (Settings > Appearance > App icon). Pure data, so node tests
 * can load it. The same ids, in the same order, live in scripts/build-app-icons.py, plugins/withAppIcons.js,
 * AppIconManager.kt and assets/app-icons/previews.ts; scripts/test-app-icons.js fails when they drift.
 */
import { readoutCopy } from './readoutCopy.ts';

export type AppIconGroup = 'train' | 'm' | 'extra';

export interface AppIconInfo {
  id: string;
  name: string;
  group: AppIconGroup;
}

export const DEFAULT_APP_ICON = 'teal';

export const APP_ICONS: readonly AppIconInfo[] = [
  { id: 'teal', name: readoutCopy.appIcons.teal, group: 'train' },
  { id: 'all-dark', name: readoutCopy.appIcons.allDark, group: 'train' },
  { id: 'lime', name: readoutCopy.appIcons.lime, group: 'train' },
  { id: 'cyan', name: readoutCopy.appIcons.cyan, group: 'train' },
  { id: 'mono', name: readoutCopy.appIcons.mono, group: 'train' },
  { id: 'mono-black', name: readoutCopy.appIcons.monoBlack, group: 'train' },
  { id: 'mono-white', name: readoutCopy.appIcons.monoWhite, group: 'train' },
  { id: 'mono-gray', name: readoutCopy.appIcons.monoGray, group: 'train' },
  { id: 'm-keycap-teal', name: readoutCopy.appIcons.keycapTeal, group: 'm' },
  { id: 'm-keycap-lime', name: readoutCopy.appIcons.keycapLime, group: 'm' },
  { id: 'm-keycap-light', name: readoutCopy.appIcons.keycapLight, group: 'm' },
  { id: 'm-keycap-mono', name: readoutCopy.appIcons.keycapMono, group: 'm' },
  { id: 'm-keycap-cyan', name: readoutCopy.appIcons.keycapCyan, group: 'm' },
  { id: 'm-bare-lime', name: readoutCopy.appIcons.mLime, group: 'm' },
  { id: 'm-bare-teal', name: readoutCopy.appIcons.mTeal, group: 'm' },
  { id: 'm-bare-mono', name: readoutCopy.appIcons.mMono, group: 'm' },
  { id: 'nose', name: readoutCopy.appIcons.nose, group: 'extra' },
  { id: 'dash', name: readoutCopy.appIcons.dash, group: 'extra' },
  { id: 'crt', name: readoutCopy.appIcons.crt, group: 'extra' },
  { id: 'amber', name: readoutCopy.appIcons.amber, group: 'extra' },
];
