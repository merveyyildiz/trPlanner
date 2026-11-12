import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { useTheme } from '../theme';
import { Text } from './Text';

export type TextFieldProps = Omit<
  TextInputProps,
  'style' | 'editable' | 'accessibilityLabel' | 'placeholderTextColor'
> & {
  label: string;
  error?: string;
  disabled?: boolean;
};

export function TextField({
  label,
  error,
  disabled = false,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const hasError = error !== undefined && error.length > 0;

  const borderColor = hasError
    ? theme.color.danger
    : focused
      ? theme.color.accent
      : theme.color.border;

  return (
    <View style={{ gap: theme.space.xs }}>
      <Text variant="labelLarge" tone={hasError ? 'danger' : 'textMuted'}>
        {label}
      </Text>
      <TextInput
        {...rest}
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
            minHeight: theme.minTouchTarget,
            paddingHorizontal: theme.space.md,
            borderRadius: theme.radius.md,
            borderColor,
            backgroundColor: theme.color.surface,
            color: theme.color.text,
            opacity: disabled ? 0.4 : 1,
          },
        ]}
      />
      {hasError ? (
        <Text variant="bodySmall" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
  },
});
