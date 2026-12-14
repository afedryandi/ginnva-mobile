import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet } from 'react-native';
import { useAppTheme } from '@/lib/theme-context';
import { hapticLight } from '@/lib/haptics';

/**
 * Saklar aktif/nonaktif satu-satunya di aplikasi (pengganti Switch bawaan, yang tampil beda di tiap perangkat:
 * Android memberi jempol hijau-toska). Trek merah saat aktif, abu lembut saat mati, jempol putih. Properti sama dengan Switch.
 */
interface Props {
  value: boolean;
  onValueChange?: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}

const WIDTH = 50;
const HEIGHT = 30;
const THUMB = 24;
const PAD = 3;

export function Toggle({ value, onValueChange, disabled, accessibilityLabel }: Props) {
  const { theme, colors } = useAppTheme();
  const progress = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(progress, { toValue: value ? 1 : 0, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
  }, [value, progress]);

  const off = theme === 'dark' ? colors.borderStrong : '#d9d9e0';
  const trackColor = progress.interpolate({ inputRange: [0, 1], outputRange: [off, colors.accent] });
  const left = progress.interpolate({ inputRange: [0, 1], outputRange: [PAD, WIDTH - THUMB - PAD] });

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      hitSlop={8}
      onPress={() => { hapticLight(); onValueChange?.(!value); }}
      style={disabled ? styles.disabled : undefined}
    >
      <Animated.View style={[styles.track, { backgroundColor: trackColor }]}>
        <Animated.View style={[styles.thumb, { left }]} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width: WIDTH, height: HEIGHT, borderRadius: HEIGHT / 2, justifyContent: 'center' },
  thumb: { position: 'absolute', top: PAD, width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: '#ffffff' },
  disabled: { opacity: 0.5 },
});
