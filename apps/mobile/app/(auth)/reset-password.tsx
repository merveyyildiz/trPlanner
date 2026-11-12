import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useAuth } from '@/features/auth/AuthProvider';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { resetPasswordFormSchema, type ResetPasswordFormValues } from '@/features/auth/schemas';
import { Banner, Button, Screen, Text, TextField } from '@/ui';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { resetPassword } = useAuth();
  const { email } = useLocalSearchParams<{ email?: string }>();
  const [apiError, setApiError] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: { code: '', newPassword: '', confirmPassword: '' },
  });

  if (email === undefined || email.length === 0) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Text variant="bodyMedium" tone="textMuted">
          Start from the reset request so we know where to send the code.
        </Text>
        <Button label="Request a code" onPress={() => router.replace('/forgot-password')} />
      </Screen>
    );
  }

  // On success the user is signed in and the auth guard swaps to the app stack.
  const onSubmit = handleSubmit(async ({ code, newPassword }) => {
    setApiError(null);
    const { error } = await resetPassword(email, code, newPassword);
    if (error !== undefined) {
      setApiError(authErrorMessage(error, 'confirmReset'));
    }
  });

  return (
    <Screen scroll edges={['left', 'right', 'bottom']}>
      <Banner
        variant="info"
        message="If an account exists with this email, we've sent a reset code."
      />
      {apiError !== null ? <Banner variant="error" message={apiError} /> : null}
      <Controller
        control={control}
        name="code"
        render={({ field: { onChange, onBlur, value } }) => (
          <TextField
            label="6-digit code"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.code?.message}
            keyboardType="number-pad"
            maxLength={6}
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            returnKeyType="next"
          />
        )}
      />
      <Controller
        control={control}
        name="newPassword"
        render={({ field: { onChange, onBlur, value } }) => (
          <TextField
            label="New password"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.newPassword?.message}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
          />
        )}
      />
      <Controller
        control={control}
        name="confirmPassword"
        render={({ field: { onChange, onBlur, value } }) => (
          <TextField
            label="Confirm new password"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.confirmPassword?.message}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={() => void onSubmit()}
          />
        )}
      />
      <Button label="Reset password" onPress={() => void onSubmit()} loading={isSubmitting} />
    </Screen>
  );
}
