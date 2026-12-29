import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Pattern, Path, Rect } from 'react-native-svg';

export function HexBackdrop({ color = '#E6C8B2', opacity = 0.05 }: { color?: string; opacity?: number }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id="hex" width="44" height="38" patternUnits="userSpaceOnUse">
            <Path
              d="M22 0 L44 11 L44 27 L22 38 L0 27 L0 11 Z"
              fill="none"
              stroke={color}
              strokeOpacity={opacity}
              strokeWidth="1"
            />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#hex)" />
      </Svg>
    </View>
  );
}
