/** Two rows of the Files list, in dp at the default text size. */
const TWO_ROWS_DP = 112;
/** What the header gives the list when the count under the title scrolls with it, in dp at the default text size, rounded up. */
const HEADER_GAIN_DP = 50;
/** "Add to queue" on a row of its own above the other buttons, gap included, in dp at the default text size, rounded up. */
const QUEUE_ROW_DP = 64;
/** One reason under "Why?", and the button that opens them, in dp at the default text size. */
const REASON_DP = 24;
const WHY_DP = 44;
/** Rows the list keeps when that row is there: with fewer it is not worth its room. */
const THREE_ROWS_DP = 168;

export interface FoundRoom {
  /** Between the sheet's title and its buttons, as measured. */
  body: number;
  /** The type chips and the line under them, as measured. */
  top: number;
  /** The window. */
  height: number;
  fontScale: number;
}

/**
 * True when chips and line above the list would leave less than two rows: they scroll with the rows then. Scrolling
 * them away also gives the list the subtitle's place and a taller sheet, so while `was` is true that gain is taken
 * off first. Without it the two layouts would take turns.
 */
export function tooTight({ body, top, height, fontScale }: FoundRoom, was: boolean): boolean {
  const scale = Math.max(1, fontScale);
  // A sheet is at most 85 percent of the window, and a tight one ends at least 16 dp under its top.
  const gain = was ? HEADER_GAIN_DP * scale + Math.max(0, height * 0.15 - 16) : 0;
  return body - top - gain < TWO_ROWS_DP * scale;
}

/**
 * True when "Add to queue" may have a row of its own in the footer. Otherwise it is an icon in the header, in the place
 * Scan again leaves free while selecting, and the list keeps every row it had. `shown` is whether that row is there
 * now: what it takes is added back first, or the two layouts would take turns.
 */
export function queueFits({ body, top, fontScale }: Omit<FoundRoom, 'height'>, shown: boolean): boolean {
  const scale = Math.max(1, fontScale);
  return body - top + (shown ? QUEUE_ROW_DP * scale : 0) - QUEUE_ROW_DP * scale >= THREE_ROWS_DP * scale;
}

/**
 * The most the open reasons may take above the rows, in dp. Past it they scroll, so the list keeps two rows; two
 * reasons can always be read.
 */
export function reasonsRoom({ body, top, fontScale }: Omit<FoundRoom, 'height'>): number {
  const scale = Math.max(1, fontScale);
  return Math.max(2 * REASON_DP * scale, body - top - (WHY_DP + TWO_ROWS_DP) * scale);
}
