import { Pressable, StyleSheet } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Copy } from 'lucide-react-native';

import { useTheme, useToast } from '@/ui';

export type CopyRefButtonProps = {
  value: string;
  accessibilityLabel?: string;
  /** Toast text after copying. */
  message?: string;
};

/** 44x44 copy button for booking codes and addresses; the only nested touchable inside a row. */
export function CopyRefButton({
  value,
  accessibilityLabel = 'Rezervasyon kodunu kopyala',
  message = 'Rezervasyon kodu kopyalandı',
}: CopyRefButtonProps) {
  const theme = useTheme();
  const toast = useToast();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        void Clipboard.setStringAsync(value);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({ message });
      }}
      style={[styles.button, { minWidth: theme.minTouchTarget, minHeight: theme.minTouchTarget }]}
    >
      <Copy size={18} color={theme.color.accent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center' },
});
