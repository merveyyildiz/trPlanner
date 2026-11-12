import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet } from 'react-native';

import { ThemeProvider, useTheme } from '../theme';
import { Text } from './Text';

export type SheetProps = {
  visible: boolean;
  onDismiss: () => void;
  title?: string;
  children: ReactNode;
};

// Web fallback: a simple centered modal since @gorhom/bottom-sheet is native-only.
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

// Native: full @gorhom/bottom-sheet experience.
function NativeSheet({ visible, onDismiss, title, children }: SheetProps) {
   
  const BottomSheet = require('@gorhom/bottom-sheet');
   
  const Reanimated = require('react-native-reanimated');

  const theme = useTheme();
  const reduceMotion = Reanimated.useReducedMotion();
  const ref = useRef<InstanceType<typeof BottomSheet.BottomSheetModal>>(null);

  const spring = BottomSheet.useBottomSheetSpringConfigs(theme.sheetSpring);
  const instant = BottomSheet.useBottomSheetTimingConfigs({ duration: 0 });

  useEffect(() => {
    if (visible) {
      ref.current?.present();
    } else {
      ref.current?.dismiss();
    }
  }, [visible]);

  const renderBackdrop = useCallback(
    (props: Record<string, unknown>) => (
      <BottomSheet.BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        pressBehavior="close"
        accessibilityLabel="Close sheet"
        accessibilityRole="button"
      />
    ),
    [],
  );

  return (
    <BottomSheet.BottomSheetModal
      ref={ref}
      onDismiss={onDismiss}
      backdropComponent={renderBackdrop}
      animationConfigs={reduceMotion ? instant : spring}
      backgroundStyle={{
        backgroundColor: theme.color.surfaceRaised,
        borderTopLeftRadius: theme.radius.lg,
        borderTopRightRadius: theme.radius.lg,
      }}
      handleIndicatorStyle={{ backgroundColor: theme.color.border }}
    >
      <BottomSheet.BottomSheetView
        style={{
          paddingHorizontal: theme.space.lg,
          paddingBottom: theme.space.xxl,
          gap: theme.space.md,
        }}
      >
        <ThemeProvider scheme={theme.scheme}>
          {title !== undefined ? (
            <Text variant="displaySmall" accessibilityRole="header">
              {title}
            </Text>
          ) : null}
          {children}
        </ThemeProvider>
      </BottomSheet.BottomSheetView>
    </BottomSheet.BottomSheetModal>
  );
}

export function Sheet(props: SheetProps) {
  if (Platform.OS === 'web') {
    return <WebSheet {...props} />;
  }
  return <NativeSheet {...props} />;
}
