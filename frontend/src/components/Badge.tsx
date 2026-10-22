/* Create a re-usable Badge component
to reduce repetition
*/

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '../themes/colors';

export interface BadgeProps {
  badgeLabel?: string;
  selected?: boolean;
  onPress?: () => void;
}

export default function Badge({ badgeLabel, selected, onPress }: BadgeProps) {
  const [internalSelected, setInternalSelected] = useState<boolean>(false);
  const isSelected = selected !== undefined ? selected : internalSelected;

  const handlePress = () => {
    if (onPress) {
      onPress();
    } else {
      setInternalSelected(!internalSelected);
    }
  };

  return (
    <Pressable
      style={({ hovered }: any) => [
        styles.default,
        hovered && styles.hovered,
        isSelected && styles.selected,
      ]}
      onPress={handlePress}
    >
      <Text style={[styles.defaultText, isSelected && styles.selectedText]}>
        {badgeLabel || 'Badge'}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  default: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, background-color',
    transitionDuration: '150ms',
    alignItems: 'center',
    width: 'fit-content',
  } as any,
  defaultText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  hovered: {
    borderColor: colors.linkText,
    transform: [{ scale: '1.05' }],
    backgroundColor: colors.surfaceHover,
  } as any,
  selected: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryLight,
  },
  selectedText: {
    color: colors.white,
    fontWeight: '700',
  },
});
