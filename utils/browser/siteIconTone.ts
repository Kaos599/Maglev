/**
 * Whether a saved site icon needs a contrasting tile behind it. The native side measures the icon once (SiteIconTone.kt)
 * and puts the result in its address as `tone=<lo>-<hi>`: the relative luminance, in thousandths, of its darker and
 * lighter visible pixels. The page colour depends on the theme, so the decision is made here.
 */
import { luminance } from '../../constants/theme';

/** Below this contrast a shape is hard to make out. Lower than WCAG's 3:1, which would tile many coloured icons. */
const MIN_CONTRAST = 2;

export function needsTile(uri: string | undefined, background: string): boolean {
  const tone = uri?.match(/[?&]tone=(\d+)-(\d+)/);
  if (!tone) return false;
  const page = luminance(background) + 0.05;
  // Bare is fine when either end stands out: a black square with a white letter reads on a black page.
  return [tone[1], tone[2]].every((end) => {
    const l = Number(end) / 1000 + 0.05;
    return Math.max(l, page) / Math.min(l, page) < MIN_CONTRAST;
  });
}
