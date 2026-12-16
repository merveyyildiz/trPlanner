import { useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Eye, EyeOff, type LucideIcon } from 'lucide-react-native';

import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { PressableScale, Text, useTheme, withOpacity } from '@/ui';

// Shared pieces of the password reset screens: an orange page frame, an icon text field and a
// pill button. They read theme tokens, so light and dark mode both work.

export function AuthFrame({
  icon: Icon,
  title,
  subtitle,
  onBack,
  children,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  onBack: () => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.color.surfaceRaised }}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[styles.content, { padding: theme.space.lg, gap: theme.space.lg }]}
          keyboardShouldPersistTaps="handled"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Geri"
            onPress={onBack}
            hitSlop={8}
            style={[
              styles.back,
              { borderColor: withOpacity(BRAND_ORANGE, 0.35), borderRadius: theme.radius.full },
            ]}
          >
            <ArrowLeft size={20} color={theme.color.text} />
          </Pressable>
          <View style={{ gap: theme.space.sm }}>
            <View
              style={[styles.badge, { backgroundColor: withOpacity(BRAND_ORANGE, 0.14) }]}
              importantForAccessibility="no-hide-descendants"
            >
              <Icon size={28} color={BRAND_ORANGE} />
            </View>
            <Text variant="displayMedium" accessibilityRole="header" style={{ fontWeight: '800' }}>
              {title}
            </Text>
            <Text variant="bodyMedium" tone="textMuted">
              {subtitle}
            </Text>
          </View>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type AuthFieldProps = Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'onBlur'
  | 'keyboardType'
  | 'maxLength'
  | 'autoComplete'
  | 'textContentType'
  | 'returnKeyType'
  | 'onSubmitEditing'
  | 'autoCapitalize'
  | 'autoCorrect'
> & {
  label: string;
  icon: LucideIcon;
  error?: string;
  /** Adds the show/hide eye and hides the text until toggled. */
  secret?: boolean;
};

export function AuthField({ label, icon: Icon, error, secret = false, ...input }: AuthFieldProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const hasError = error !== undefined && error.length > 0;
  const border = hasError
    ? theme.color.danger
    : focused
      ? BRAND_ORANGE
      : withOpacity(BRAND_ORANGE, 0.35);
  return (
    <View style={{ gap: 6 }}>
      <Text variant="labelLarge" style={{ paddingLeft: 4 }}>
        {label}
      </Text>
      <View
        style={[
          styles.inputRow,
          { borderColor: border, backgroundColor: theme.color.surface, borderRadius: 14 },
        ]}
      >
        <Icon size={20} color={theme.color.textMuted} />
        <TextInput
          {...input}
          accessibilityLabel={label}
          secureTextEntry={secret && !visible}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            setFocused(false);
            input.onBlur?.(event);
          }}
          placeholderTextColor={theme.color.textMuted}
          style={[styles.input, { color: theme.color.text }]}
        />
        {secret ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Şifreyi gizle' : 'Şifreyi göster'}
            onPress={() => setVisible((v) => !v)}
            hitSlop={8}
          >
            {visible ? (
              <EyeOff size={20} color={theme.color.textMuted} />
            ) : (
              <Eye size={20} color={theme.color.textMuted} />
            )}
          </Pressable>
        ) : null}
      </View>
      {hasError ? (
        <Text variant="bodySmall" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function AuthButton({
  label,
  onPress,
  loading = false,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
}) {
  const theme = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: loading, busy: loading }}
      disabled={loading}
      onPress={onPress}
      style={[
        styles.button,
        {
          minHeight: 52,
          borderRadius: theme.radius.full,
          backgroundColor: BRAND_ORANGE,
          opacity: loading ? 0.6 : 1,
        },
      ]}
    >
      <Text variant="labelLarge" tone="accentText" style={{ fontWeight: '700' }}>
        {loading ? 'Gönderiliyor…' : label}
      </Text>
    </PressableScale>
  );
}

export function AuthLink({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ minHeight: theme.minTouchTarget, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text variant="labelLarge" tone="accent">
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1 },
  back: {
    width: 44,
    height: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  input: { flex: 1, minHeight: 48, fontSize: 15 },
  button: { alignItems: 'center', justifyContent: 'center' },
});
