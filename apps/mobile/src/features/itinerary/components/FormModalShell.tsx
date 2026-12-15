import { useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Dialog, Text, useTheme } from '@/ui';

export type FormModalShellProps = {
  title: string;
  canSave: boolean;
  dirty: boolean;
  /** Why the last save failed (the form stays open with what the user typed). */
  saveError?: string | null;
  onSave: () => void;
  onClose: () => void;
  children: ReactNode;
};

// Same chrome as ItemFormModal (Vazgeç / title / Kaydet, unsaved-changes dialog) for the transport
// and stay forms. Android back = Vazgeç, through Modal.onRequestClose.
export function FormModalShell({
  title,
  canSave,
  dirty,
  saveError = null,
  onSave,
  onClose,
  children,
}: FormModalShellProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const requestClose = (): void => {
    if (dirty) {
      setConfirmDiscard(true);
    } else {
      onClose();
    }
  };

  return (
    <Modal
      visible
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={requestClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.flex, { backgroundColor: theme.color.surfaceRaised }]}
      >
        <View
          style={[
            styles.header,
            {
              paddingHorizontal: theme.space.lg,
              borderBottomColor: theme.color.border,
              paddingTop: 12 + insets.top,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Vazgeç"
            onPress={requestClose}
            style={[styles.headerButton, { minHeight: theme.minTouchTarget }]}
          >
            <Text variant="labelLarge">Vazgeç</Text>
          </Pressable>
          <Text variant="titleMedium" accessibilityRole="header">
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kaydet"
            accessibilityState={{ disabled: !canSave }}
            disabled={!canSave}
            onPress={onSave}
            style={[
              styles.headerButton,
              { minHeight: theme.minTouchTarget, opacity: canSave ? 1 : 0.4 },
            ]}
          >
            <Text variant="labelLarge" tone="accent">
              Kaydet
            </Text>
          </Pressable>
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{
            padding: theme.space.lg,
            gap: theme.space.lg,
            paddingBottom: theme.space.xxxl + insets.bottom,
          }}
        >
          {children}
          {saveError !== null ? (
            <Text variant="bodySmall" tone="danger" accessibilityRole="alert">
              {saveError}
            </Text>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <Dialog
        visible={confirmDiscard}
        title="Değişiklikler kaydedilmedi. Çıkılsın mı?"
        onRequestClose={() => setConfirmDiscard(false)}
        actions={[
          { label: 'Düzenlemeye dön', tone: 'primary', onPress: () => setConfirmDiscard(false) },
          { label: 'Kaydetmeden çık', tone: 'danger', onPress: onClose },
        ]}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  headerButton: {
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
});
