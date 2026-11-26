// Wraps emoji and symbols used purely as decoration (⏱, ⏳, 🔥, platform icons…)
// so screen readers skip them: "⏱ ~30-45m" is read as "~30-45m", not "stopwatch ~30-45m".
// Use it inside another <Text> so it inherits that text's style.
import React from 'react';
import { Text } from 'react-native';

export default function Decorative({ children }: { children: React.ReactNode }) {
  return (
    <Text aria-hidden accessibilityElementsHidden importantForAccessibility="no">
      {children}
    </Text>
  );
}
