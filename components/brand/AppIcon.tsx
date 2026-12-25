import React from 'react';
import Svg, { G, Path, Rect } from 'react-native-svg';
import { shareCardColors } from '../../constants/theme';
import { MARK_BODY, MARK_CYAN, MARK_LIME, MARK_LINES, MARK_RAILS, MARK_VIEWBOX } from './markPaths';

const [MARK_X, MARK_Y, MARK_W, MARK_H] = MARK_VIEWBOX.split(' ').map(Number);

/** The app icon: the mark with its speed lines on the teal tile. The same in every theme, like the icon on the phone. */
export function AppIcon({ size }: { size: number }) {
  // The mark fills 20 of the tile's 26 units across, centred.
  const s = 20 / MARK_W;
  return (
    <Svg width={size} height={size} viewBox="0 0 26 26">
      <Rect width={26} height={26} rx={6} fill={shareCardColors.tile} />
      <G transform={`translate(3 ${13 - (MARK_H * s) / 2}) scale(${s}) translate(${-MARK_X} ${-MARK_Y})`}>
        <Path d={MARK_LINES} fill={MARK_CYAN} />
        <Path d={MARK_BODY} fill={MARK_LIME} fillRule="evenodd" />
        <Path d={MARK_RAILS} fill={MARK_CYAN} />
      </G>
    </Svg>
  );
}
