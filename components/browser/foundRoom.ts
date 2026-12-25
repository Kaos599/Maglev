/** Two rows of the Files list, in dp at the default text size. */
const TWO_ROWS_DP = 112;
/** What the header gives the list when the count under the title scrolls with it, in dp at the default text size, rounded up. */
const HEADER_GAIN_DP = 46;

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
