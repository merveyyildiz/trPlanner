import { useState } from 'react';
import { Image, Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale, Text, useTheme } from '@/ui';

export type ImageViewerProps = {
  visible: boolean;
  title: string;
  /** `file://` uri of the stored image. */
  uri: string;
  onClose: () => void;
  /** `Başka uygulamada aç`. */
  onOpenExternally: () => void;
};

/** Full-screen image (UX spec S4). No zoom in 9b; the external app is the way to zoom or print. */
export function ImageViewer({ visible, title, uri, onClose, onOpenExternally }: ImageViewerProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.root, { backgroundColor: '#000000' }]}>
        <View
          style={[
            styles.header,
            { paddingHorizontal: theme.space.lg, gap: theme.space.md, paddingTop: 12 + insets.top },
          ]}
        >
          <Text variant="titleMedium" style={[styles.flex, styles.light]} numberOfLines={1}>
            {title}
          </Text>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Kapat"
            onPress={onClose}
            style={[styles.button, { minHeight: theme.minTouchTarget }]}
          >
            <Text variant="labelLarge" style={styles.light}>
              Kapat
            </Text>
          </PressableScale>
        </View>

        <View style={styles.flex}>
          {failed ? (
            <View style={[styles.center, { padding: theme.space.xl }]}>
              <Text variant="bodyLarge" style={styles.light} accessibilityRole="alert">
                Bu görsel burada önizlenemiyor.
              </Text>
            </View>
          ) : (
            <Image
              source={{ uri }}
              resizeMode="contain"
              accessibilityLabel={title}
              onError={() => setFailed(true)}
              style={styles.flex}
            />
          )}
        </View>

        <View
          style={[
            styles.footer,
            { padding: theme.space.lg, paddingBottom: theme.space.lg + insets.bottom },
          ]}
        >
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Başka uygulamada aç"
            onPress={onOpenExternally}
            style={[styles.button, { minHeight: theme.minTouchTarget }]}
          >
            <Text variant="labelLarge" style={styles.light}>
              Başka uygulamada aç
            </Text>
          </PressableScale>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingTop: 12 },
  footer: { alignItems: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  button: { justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  light: { color: '#ffffff' },
});
