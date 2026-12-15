import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme';
import { Text } from './Text';

export type SheetProps = {
  visible: boolean;
  onDismiss: () => void;
  title?: string;
  children: ReactNode;
};

// Web: a centered modal; the native sheet slides up from the bottom.
function WebSheet({ visible, onDismiss, title, children }: SheetProps) {
  const theme = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <Pressable
        style={[webStyles.backdrop, { backgroundColor: theme.color.overlay }]}
        onPress={onDismiss}
      >
        <Pressable
          style={[
            webStyles.content,
            {
              backgroundColor: theme.color.surfaceRaised,
              borderRadius: theme.radius.lg,
              padding: theme.space.lg,
              gap: theme.space.md,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          {title !== undefined ? (
            <Text variant="displaySmall" accessibilityRole="header">
              {title}
            </Text>
          ) : null}
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const webStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    width: '90%',
    maxWidth: 500,
    maxHeight: '80%',
  },
});

// Native: a plain RN Modal that slides up. @gorhom/bottom-sheet's BottomSheetModal silently failed
// to mount its content on Android with the current RN/reanimated/gesture-handler stack (ADR 0025);
// Modal is the same mechanism the forms and dialogs already rely on, and it keeps React context.
function NativeSheet({ visible, onDismiss, title, children }: SheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const reduceMotion = useRef(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) reduceMotion.current = enabled;
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setMounted(true);
    }
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: reduceMotion.current ? 0 : visible ? theme.duration.slow : theme.duration.normal,
      easing: visible ? theme.easing.enter : theme.easing.exit,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      // Unmount only once the exit animation really ended; an interrupted one means it reopened.
      if (finished && !visible) setMounted(false);
    });
    return () => animation.stop();
  }, [visible, progress, theme]);

  if (!mounted) {
    return null;
  }

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [windowHeight, 0],
  });

  return (
    <Modal
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onDismiss}
    >
      <View style={nativeStyles.root}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.color.overlay, opacity: progress },
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel="Close sheet"
          />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            nativeStyles.panel,
            {
              maxHeight: windowHeight * 0.9,
              backgroundColor: theme.color.surfaceRaised,
              borderTopLeftRadius: theme.radius.lg,
              borderTopRightRadius: theme.radius.lg,
              transform: [{ translateY }],
            },
          ]}
        >
          <View
            style={[nativeStyles.handle, { backgroundColor: theme.color.border }]}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: theme.space.lg,
              paddingBottom: theme.space.xxl + insets.bottom,
              gap: theme.space.md,
            }}
          >
            {title !== undefined ? (
              <Text variant="displaySmall" accessibilityRole="header">
                {title}
              </Text>
            ) : null}
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const nativeStyles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  panel: {
    width: '100%',
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginTop: 8,
    marginBottom: 12,
  },
});

export function Sheet(props: SheetProps) {
  if (Platform.OS === 'web') {
    return <WebSheet {...props} />;
  }
  return <NativeSheet {...props} />;
}
