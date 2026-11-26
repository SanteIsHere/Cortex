import React, { useCallback, useRef, useState } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { colors } from '../themes/colors';

type ToastKind = 'success' | 'error';

export function useToast() {
  const anim = useRef(new Animated.Value(-80)).current;
  const [toast, setToast] = useState<{ message: string; kind: ToastKind } | null>(null);

  const showToast = useCallback((message: string, kind: ToastKind = 'success') => {
    setToast({ message, kind });
    anim.setValue(-80);
    Animated.sequence([
      Animated.timing(anim, { toValue: 20, duration: 250, useNativeDriver: true }),
      Animated.delay(2600),
      Animated.timing(anim, { toValue: -80, duration: 250, useNativeDriver: true }),
    ]).start(() => setToast(null));
  }, [anim]);

  const toastElement = toast ? (
    <Animated.View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      style={[
        styles.container,
        toast.kind === 'error' && styles.error,
        { transform: [{ translateY: anim }] },
      ]}
    >
      <Text style={styles.text}>{toast.message}</Text>
    </Animated.View>
  ) : null;

  return { showToast, toastElement };
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute', top: 0, left: '50%', marginLeft: -160, width: 320,
    backgroundColor: colors.successBackground, borderColor: colors.success, borderWidth: 1,
    borderRadius: 12, paddingVertical: 10, paddingHorizontal: 16, zIndex: 999,
    alignItems: 'center', boxShadow: '0 8px 16px rgba(0, 0, 0, 0.4)',
  } as any,
  error: { backgroundColor: colors.dangerBg, borderColor: colors.danger },
  text: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
});
