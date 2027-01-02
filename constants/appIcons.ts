/**
 * Launcher icons the user can pick (Settings > Appearance > App icon). Pure data, so node tests
 * can load it. The generator, manifest plugin and Kotlin must agree on the selectable IDs.
 * Retired aliases stay installed for existing selections and are absent from this list.
 */
import { readoutCopy } from './readoutCopy.ts';

export type AppIconGroup = 'train' | 'extra';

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
  { id: 'crt', name: readoutCopy.appIcons.crt, group: 'extra' },
  { id: 'amber', name: readoutCopy.appIcons.amber, group: 'extra' },
  { id: 'night-train', name: readoutCopy.appIcons.nightTrain, group: 'extra' },
  { id: 'test-track', name: readoutCopy.appIcons.testTrack, group: 'extra' },
  { id: 'blueprint', name: readoutCopy.appIcons.blueprint, group: 'extra' },
  { id: 'amber-inverse', name: readoutCopy.appIcons.amberInverse, group: 'extra' },
  { id: 'cyberpunk', name: readoutCopy.appIcons.cyberpunk, group: 'extra' },
  { id: 'sakura', name: readoutCopy.appIcons.sakura, group: 'extra' },
  { id: 'liquid-glass', name: readoutCopy.appIcons.liquidGlass, group: 'extra' },
  { id: 'blackout', name: readoutCopy.appIcons.blackout, group: 'extra' },
  { id: 'game-boy', name: readoutCopy.appIcons.gameBoy, group: 'extra' },
  { id: 'vaporwave', name: readoutCopy.appIcons.vaporwave, group: 'extra' },
  { id: 'chrome', name: readoutCopy.appIcons.chrome, group: 'extra' },
  { id: 'interstellar', name: readoutCopy.appIcons.interstellar, group: 'extra' },
];
