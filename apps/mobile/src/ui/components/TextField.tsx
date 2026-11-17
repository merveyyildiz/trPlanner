import { type ReactElement, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';

import { useTheme } from '../theme';
import { Text } from './Text';

export type TextFieldProps = Omit<
  TextInputProps,
  'style' | 'editable' | 'accessibilityLabel' | 'placeholderTextColor'
> & {
  label: string;
  error?: string;
  disabled?: boolean;
  leftIcon?: ReactElement;
};

const noOutline = { outlineStyle: 'none' } as Record<string, string>;

export function TextField({
  label,
  error,
  disabled = false,
  leftIcon,
  secureTextEntry,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const hasError = error !== undefined && error.length > 0;
  const isSecure = secureTextEntry === true;

  const borderColor = hasError
    ? theme.color.danger
    : focused
      ? theme.color.accent
      : theme.color.border;

  return (
    <View style={{ gap: theme.space.xs }}>
      {label.length > 0 ? (
        <Text variant="labelLarge" tone={hasError ? 'danger' : 'textMuted'}>
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputRow,
          {
            minHeight: theme.minTouchTarget,
            borderRadius: theme.radius.lg,
            borderColor,
            backgroundColor: theme.color.surface,
            opacity: disabled ? 0.4 : 1,
          },
        ]}
      >
        {leftIcon !== undefined ? (
          <View style={[styles.iconSlot, { paddingLeft: theme.space.md }]}>{leftIcon}</View>
        ) : null}
        <TextInput
          {...rest}
          secureTextEntry={isSecure ? hidden : false}
          editable={!disabled}
          accessibilityLabel={hasError ? `${label}, error: ${error}` : label}
          accessibilityState={{ disabled }}
          placeholderTextColor={theme.color.textMuted}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            theme.type.bodyLarge,
            styles.input,
            {
              paddingLeft: leftIcon !== undefined ? theme.space.sm : theme.space.md,
              paddingRight: isSecure ? 44 : theme.space.md,
              color: theme.color.text,
            },
            noOutline,
          ]}
        />
        {isSecure ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            onPress={() => setHidden((v) => !v)}
            hitSlop={8}
            style={[styles.toggleSlot, { paddingRight: theme.space.md }]}
          >
            {hidden ? (
              <Eye size={20} color={theme.color.textMuted} />
            ) : (
              <EyeOff size={20} color={theme.color.textMuted} />
            )}
          </Pressable>
        ) : null}
      </View>
      {hasError ? (
        <Text variant="bodySmall" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  iconSlot: {
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minHeight: 44,
  },
  toggleSlot: {
    justifyContent: 'center',
    alignItems: 'center',
  },
});
