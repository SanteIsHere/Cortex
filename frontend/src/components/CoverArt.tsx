
// Shows game art at any frame size without cropping or zooming it.
// Game art comes in different shapes (portrait box covers from IGDB, wide RAWG
// backgrounds), so a fixed frame with resizeMode="cover" either cuts off titles
// or blows the image up. Instead we stack two copies of the image:
//   1. a blurred copy stretched to fill the frame (no empty bars), and
//   2. the sharp copy on top, scaled to fit entirely inside the frame.
import React from 'react';
import { Image, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { colors } from '../themes/colors';

interface CoverArtProps {
  uri: string;
  /** Frame size and shape: width/height or aspectRatio, borderRadius, margins. */
  style?: StyleProp<ViewStyle>;
  blurRadius?: number;
}

export default function CoverArt({ uri, style, blurRadius = 20 }: CoverArtProps) {
  return (
    // Cover art sits next to the game's title, so it's decorative for screen readers.
    <View style={[styles.frame, style]} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={blurRadius} />
      <View style={styles.dim} />
      <Image source={{ uri }} style={styles.image} resizeMode="contain" />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', backgroundColor: colors.surfaceModal },
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(9, 13, 22, 0.35)' },
  image: { width: '100%', height: '100%' },
});
