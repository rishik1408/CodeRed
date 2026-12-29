import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, Path, Pattern, Rect } from 'react-native-svg';

const R = 27;
const W = Math.sqrt(3) * R;
const H = 3 * R;

// One tile of a pointy-top hexagon lattice; repeating it draws the whole grid with a single path.
const TILE = [
  `M0 ${R / 2} L${W / 2} 0 L${W} ${R / 2}`,
  `M0 ${R / 2} V${(R * 3) / 2} L${W / 2} ${R * 2} L${W} ${(R * 3) / 2} V${R / 2}`,
  `M${W / 2} ${R * 2} V${H}`,
].join(' ');

/** The web app's hexagon ShapeGrid backdrop, drawn still to spare the battery. */
export function HexGridBackdrop({ variant = 'light' }: { variant?: 'dark' | 'light' }) {
  const { width, height } = useWindowDimensions();
  const stroke = variant === 'dark' ? 'rgba(230, 200, 178, 0.09)' : 'rgba(138, 108, 134, 0.10)';
  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} aria-hidden>
      <Svg width={width} height={height}>
        <Defs>
          <Pattern id={`hex-${variant}`} width={W} height={H} patternUnits="userSpaceOnUse">
            <Path d={TILE} stroke={stroke} strokeWidth={1} fill="none" />
          </Pattern>
        </Defs>
        <Rect width={width} height={height} fill={`url(#hex-${variant})`} />
      </Svg>
    </View>
  );
}
