import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/ui/components/Text';
import { useTheme } from '@/ui/theme';

import type { ReorderResult } from './mock';

// JS-thread frame counter only: it counts requestAnimationFrame callbacks per second, so it drops
// when the JS thread is busy. UI-thread fps (what the user sees while dragging) must be measured
// with the Android Perf Monitor / `adb shell dumpsys gfxinfo` in a RELEASE build; dev builds run
// Reanimated far slower and give false failures.
function useJsFps(): number {
  const [fps, setFps] = useState(0);
  const frames = useRef(0);
  useEffect(() => {
    let raf = 0;
    let windowStart = Date.now();
    const tick = (): void => {
      frames.current += 1;
      const now = Date.now();
      if (now - windowStart >= 1000) {
        setFps(Math.round((frames.current * 1000) / (now - windowStart)));
        frames.current = 0;
        windowStart = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return fps;
}

type Props = {
  drops: number;
  last: ReorderResult | null;
};

export function SpikeOverlay({ drops, last }: Props) {
  const theme = useTheme();
  const fps = useJsFps();
  return (
    <View
      accessible
      accessibilityLabel={`Drops ${drops}. JS fps ${fps}.`}
      style={[styles.box, { backgroundColor: theme.color.overlay, borderRadius: theme.radius.md }]}
      pointerEvents="none"
    >
      <Text variant="bodySmall" style={styles.text}>
        {`drops ${drops}  |  last ${last ? `${last.from + 1} -> ${last.to + 1}` : '-'}  |  JS ${fps} fps`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', bottom: 16, left: 16, right: 16, padding: 8 },
  text: { color: '#FFFFFF' },
});
