/* Create a re-usable Badge component
to reduce repetition
*/

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, ViewStyle, TextStyle } from 'react-native';
import { colors } from '../themes/colors';

export type BadgeType = 'standard' | 'danger';

export interface BadgeProps {
  badgeType?: BadgeType;
  badgeLabel?: string;
  selected?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
  textStyle?: TextStyle;
  /** 'checkbox' for multi-select groups (default), 'radio' for pick-one groups, 'button' for a plain action. */
  selectionRole?: 'checkbox' | 'radio' | 'button';
}

export default function Badge({
  badgeLabel = 'Badge',
  selected,
  onPress,
  badgeType = 'standard',
  style,
  textStyle,
  selectionRole = 'checkbox',
}: BadgeProps) {
  const [internalSelected, setInternalSelected] = useState<boolean>(false);
  const isSelected = selected !== undefined ? selected : internalSelected;

  const handlePress = () => {
    if (onPress) {
      onPress();
    } else {
      setInternalSelected((prev) => !prev);
    }
  };

  const isDanger = badgeType === 'danger';

  return (
    <Pressable
      accessibilityRole={selectionRole}
      accessibilityState={selectionRole === 'button' ? undefined : { checked: isSelected }}
      accessibilityLabel={badgeLabel}
      style={({ hovered }: any) => [
        styles.base,
        isDanger ? styles.dangerBase : styles.standardBase,
        hovered && (isDanger ? styles.dangerHovered : styles.standardHovered),
        isSelected && (isDanger ? styles.dangerSelected : styles.standardSelected),
        style,
      ]}
      onPress={handlePress}
    >
      <Text
        style={[
          styles.baseText,
          isDanger ? styles.dangerText : styles.standardText,
          isSelected && (isDanger ? styles.dangerSelectedText : styles.standardSelectedText),
          textStyle,
        ]}
      >
        {isSelected ? `✓ ${badgeLabel}` : badgeLabel}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    // Chips sit in dense groups with 8px gaps; 36px clears the WCAG 2.2 AA 24px minimum comfortably
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, background-color, box-shadow',
    transitionDuration: '150ms',
    width: 'fit-content',
  } as any,
  baseText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },

  // Standard Variant (Indigo / Slate)
  standardBase: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  standardText: {
    color: colors.textMuted,
  },
  standardHovered: {
    borderColor: colors.linkText,
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -1 }],
  } as any,
  standardSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryLight,
  },
  standardSelectedText: {
    color: colors.white,
    fontWeight: '700',
  },

  // Danger Variant (Red / Destructive)
  dangerBase: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.border,
  },
  dangerText: {
    color: colors.dangerText,
  },
  dangerHovered: {
    borderColor: colors.dangerBorderHover,
    backgroundColor: colors.dangerBgHover,
    transform: [{ translateY: -1 }],
  } as any,
  dangerSelected: {
    backgroundColor: colors.danger,
    borderColor: colors.dangerBorderHover,
  },
  dangerSelectedText: {
    color: colors.white,
    fontWeight: '700',
  },
});
