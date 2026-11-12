import {
  Platform,
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '../theme';

type PressableScaleProps = Omit<PressableProps, 'style'> & {
  style?: ViewStyle | ViewStyle[];
  restOpacity?: number;
};

// Web: simple Pressable with opacity feedback (no Reanimated).
function WebPressableScale({ style, restOpacity = 1, ...rest }: PressableScaleProps) {
  return (
    <Pressable
      {...rest}
      style={({ pressed }) =>
        [style, { opacity: pressed ? restOpacity * 0.85 : restOpacity }] as ViewStyle[]
      }
    />
  );
}

// Native: animated press feedback on the UI thread via Reanimated.
function NativePressableScale({
  onPressIn,
  onPressOut,
  style,
  restOpacity = 1,
  ...rest
}: PressableScaleProps) {
   
  const Animated = require('react-native-reanimated');
  const { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } = Animated;
  const AnimatedPressable = Animated.default.createAnimatedComponent(Pressable);

  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: restOpacity * (1 - pressed.value * (1 - theme.pressFeedback.opacity)),
    transform: reduceMotion ? [] : [{ scale: 1 - pressed.value * (1 - theme.pressFeedback.scale) }],
  }));

  const animate = (to: number) => {
    pressed.value = withTiming(to, { duration: theme.duration.press });
  };

  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(event: GestureResponderEvent) => {
        animate(1);
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        animate(0);
        onPressOut?.(event);
      }}
      style={[style, animatedStyle]}
    />
  );
}

export function PressableScale(props: PressableScaleProps) {
  if (Platform.OS === 'web') {
    return <WebPressableScale {...props} />;
  }
  return <NativePressableScale {...props} />;
}
