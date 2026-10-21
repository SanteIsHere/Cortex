/* Create a re-usable Badge component
to reduce repetition
*/

import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text
} from 'react-native';
import { colors } from '../themes/colors';

/** Interface for the Badge -
 * Properties and actions are set
 * by the parent component
 *
 */
interface BadgeProps {
  badgeLabel?: string;
}



export default function Badge({badgeLabel}: BadgeProps ) {
  /* State Variables and Handlers */
  // Selected state and setter
  const [isSelected, setIsSelected] = useState<boolean>(false);



  /* Component Rendering (JSX) */
  return (
    // Style changes according to badge state
    <Pressable style={
      ({hovered}: any) =>
      [
        styles.default,
        hovered && styles.hovered,
        isSelected && styles.selected
      ]} onPress={() => setIsSelected(!isSelected)} >
      <Text style={styles.defaultText}>{badgeLabel ? badgeLabel : "Badge"}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  default: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#334155',
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, background-color',
    transitionDuration: '150ms',
    alignItems: "center",
    width: "fit-content"
  } as any, // Default style for a badge
  defaultText: {color: colors.textMuted}, // Default Text color
  hovered: {
        borderColor: colors.,
        transform: [{ scale: "1.05" }],
        backgroundColor: colors.surface,
  } as any, // Style for a hovered badge
  selected: {
    backgroundColor:
  } // Style for a selected/active badge
})
