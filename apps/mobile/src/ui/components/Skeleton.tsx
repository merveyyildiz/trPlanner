import { useEffect, useRef } from 'react';
import { Animated as RNAnimated, Easing, Platform, View } from 'react-native';

import { useTheme } from '../theme';

export type SkeletonProps =
  | { shape: 'rect'; width?: number | `${number}%`; height: number }
  | { shape: 'circle'; size: number }
  | { shape: 'text'; lines?: number };

const TEXT_LINE_HEIGHT = 14;
const PULSE_DURATION = 900;

const hidden = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

// Web: RN Animated API (no Reanimated).
function WebSkeleton(props: SkeletonProps) {
  const theme = useTheme();
  const pulse = useRef(new RNAnimated.Value(1)).current;

  useEffect(() => {
    const animation = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(pulse, {
          toValue: 0.5,
          duration: PULSE_DURATION,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        RNAnimated.timing(pulse, {
          toValue: 1,
          duration: PULSE_DURATION,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  const animatedStyle = { opacity: pulse };
  const fill = { backgroundColor: theme.color.border };

  switch (props.shape) {
    case 'rect':
      return (
        <RNAnimated.View
          {...hidden}
          style={[
            fill,
            { width: props.width ?? '100%', height: props.height, borderRadius: theme.radius.md },
            animatedStyle,
          ]}
        />
      );
    case 'circle':
      return (
        <RNAnimated.View
          {...hidden}
          style={[
            fill,
            { width: props.size, height: props.size, borderRadius: theme.radius.full },
            animatedStyle,
          ]}
        />
      );
    case 'text': {
      const lines = props.lines ?? 3;
      return (
        <View {...hidden} style={{ gap: theme.space.sm }}>
          {Array.from({ length: lines }, (_, index) => (
            <RNAnimated.View
              key={index}
              style={[
                fill,
                {
                  height: TEXT_LINE_HEIGHT,
                  borderRadius: theme.radius.sm,
                  width: index === lines - 1 && lines > 1 ? '60%' : '100%',
                },
                animatedStyle,
              ]}
            />
          ))}
        </View>
      );
    }
    default: {
      const unreachable: never = props;
      return unreachable;
    }
  }
}

// Native: Reanimated for UI-thread animation + reduced motion support.
function NativeSkeleton(props: SkeletonProps) {
   
  const Reanimated = require('react-native-reanimated');
  const {
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withRepeat,
    withTiming,
    cancelAnimation,
    Easing: REasing,
  } = Reanimated;
  const AnimatedView = Reanimated.default.View;

  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(
      withTiming(0.5, { duration: PULSE_DURATION, easing: REasing.inOut(REasing.ease) }),
      -1,
      true,
    );
    return () => cancelAnimation(pulse);
  }, [reduceMotion, pulse, withRepeat, withTiming, cancelAnimation, REasing]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const fill = { backgroundColor: theme.color.border };

  switch (props.shape) {
    case 'rect':
      return (
        <AnimatedView
          {...hidden}
          style={[
            fill,
            { width: props.width ?? '100%', height: props.height, borderRadius: theme.radius.md },
            animatedStyle,
          ]}
        />
      );
    case 'circle':
      return (
        <AnimatedView
          {...hidden}
          style={[
            fill,
            { width: props.size, height: props.size, borderRadius: theme.radius.full },
            animatedStyle,
          ]}
        />
      );
    case 'text': {
      const lines = props.lines ?? 3;
      return (
        <View {...hidden} style={{ gap: theme.space.sm }}>
          {Array.from({ length: lines }, (_, index) => (
            <AnimatedView
              key={index}
              style={[
                fill,
                {
                  height: TEXT_LINE_HEIGHT,
                  borderRadius: theme.radius.sm,
                  width: index === lines - 1 && lines > 1 ? '60%' : '100%',
                },
                animatedStyle,
              ]}
            />
          ))}
        </View>
      );
    }
    default: {
      const unreachable: never = props;
      return unreachable;
    }
  }
}

export function Skeleton(props: SkeletonProps) {
  if (Platform.OS === 'web') {
    return <WebSkeleton {...props} />;
  }
  return <NativeSkeleton {...props} />;
}
