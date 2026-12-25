import type { ThemeColors } from './theme';

/**
 * Wraps a `makeStyles(colors)` so every row, chip and button on a screen shares one style sheet instead of building its
 * own. Safe with live fonts too: ThemeProvider makes a new `colors` object whenever the mode, accent or font style
 * changes, so a kept sheet is never one from before the change. Only for makers that read nothing but `colors` and the
 * tokens in constants/.
 */
export function perTheme<T>(make: (colors: ThemeColors) => T): (colors: ThemeColors) => T {
  const kept = new WeakMap<ThemeColors, T>();
  return (colors) => {
    let styles = kept.get(colors);
    if (styles === undefined) {
      styles = make(colors);
      kept.set(colors, styles);
    }
    return styles;
  };
}
