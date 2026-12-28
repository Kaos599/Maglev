import type { ExtRecipe } from '../lists/schema.ts';
import { getAppliedFile } from '../lists/store.ts';

export const DEFAULT_EXT_RECIPE: Readonly<ExtRecipe> = {
  version: 1,
  tableClass: 'search-table',
  titleClass: 'torrent-title-link',
  idClass: 'search-magnet-btn',
};

/** Read at parse time so an applied list update takes effect without restarting the app. */
export function extRecipe(): Readonly<ExtRecipe> {
  return getAppliedFile()?.sources.ext?.recipe ?? DEFAULT_EXT_RECIPE;
}
