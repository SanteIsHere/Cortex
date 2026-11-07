// frontend/src/components/Carousel.tsx
// A horizontal FlatList with previous/next arrow buttons.
// On desktop browsers a mouse wheel can't scroll a horizontal list, so the arrows
// make every card reachable. Touch and trackpad scrolling still work as before.
import React, { useRef, useState } from 'react';
import {
  FlatList,
  FlatListProps,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors } from '../themes/colors';

type CarouselProps<T> = Omit<FlatListProps<T>, 'horizontal'>;

// Small tolerance so rounding doesn't leave an arrow showing at the very edge.
const EDGE_TOLERANCE = 4;

export default function Carousel<T>(props: CarouselProps<T>) {
  const listRef = useRef<FlatList<T>>(null);
  const [offset, setOffset] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);

  const maxOffset = Math.max(0, contentWidth - viewportWidth);
  const canScrollLeft = offset > EDGE_TOLERANCE;
  const canScrollRight = offset < maxOffset - EDGE_TOLERANCE;

  // Move by most of a "page" so one card stays visible for context.
  const scrollByPage = (direction: -1 | 1) => {
    const target = Math.min(maxOffset, Math.max(0, offset + direction * viewportWidth * 0.8));
    listRef.current?.scrollToOffset({ offset: target, animated: true });
  };

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setOffset(e.nativeEvent.contentOffset.x);
    props.onScroll?.(e);
  };

  const handleLayout = (e: LayoutChangeEvent) => {
    setViewportWidth(e.nativeEvent.layout.width);
    props.onLayout?.(e);
  };

  const handleContentSizeChange = (w: number, h: number) => {
    setContentWidth(w);
    props.onContentSizeChange?.(w, h);
  };

  return (
    <View style={styles.wrapper}>
      <FlatList
        showsHorizontalScrollIndicator={false}
        {...props}
        ref={listRef}
        horizontal
        onScroll={handleScroll}
        scrollEventThrottle={16}
        onLayout={handleLayout}
        onContentSizeChange={handleContentSizeChange}
      />

      {canScrollLeft && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scroll left"
          style={({ hovered }: any) => [styles.arrow, styles.arrowLeft, hovered && styles.arrowHover]}
          onPress={() => scrollByPage(-1)}
        >
          <Text style={styles.arrowText}>‹</Text>
        </Pressable>
      )}
      {canScrollRight && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scroll right"
          style={({ hovered }: any) => [styles.arrow, styles.arrowRight, hovered && styles.arrowHover]}
          onPress={() => scrollByPage(1)}
        >
          <Text style={styles.arrowText}>›</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { position: 'relative' },
  arrow: {
    position: 'absolute',
    top: '40%',
    width: 40,
    height: 40,
    marginTop: -20,
    borderRadius: 20,
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    opacity: 0.92,
    cursor: 'pointer',
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
    transitionDuration: '150ms',
  } as any,
  arrowLeft: { left: 6 },
  arrowRight: { right: 6 },
  arrowHover: {
    backgroundColor: colors.primary,
    borderColor: colors.linkText,
    opacity: 1,
  } as any,
  arrowText: { color: colors.textPrimary, fontSize: 26, lineHeight: 28, fontWeight: '600', marginTop: -2 },
});
