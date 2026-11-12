import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { apiClient } from '@/api/client';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { forgotPasswordFormSchema, type ForgotPasswordFormValues } from '@/features/auth/schemas';
import { Banner, Button, Screen, Text, TextField } from '@/ui';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [apiError, setApiError] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordFormSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = handleSubmit(async ({ email }) => {
    setApiError(null);
    const result = await apiClient.post<undefined>('/auth/password-reset/request', { email });
    if ('error' in result) {
      setApiError(authErrorMessage(result.error, 'requestReset'));
      return;
    }
    router.push({ pathname: '/reset-password', params: { email } });
  });

  return (
    <Screen scroll edges={['left', 'right', 'bottom']}>
      <Text variant="bodyMedium" tone="textMuted">
        Enter the email you signed up with and we will send you a 6-digit code.
      </Text>
      {apiError !== null ? <Banner variant="error" message={apiError} /> : null}
      <Controller
        control={control}
        name="email"
        render={({ field: { onChange, onBlur, value } }) => (
          <TextField
            label="Email"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.email?.message}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="done"
            onSubmitEditing={() => void onSubmit()}
          />
        )}
      />
      <Button label="Send reset code" onPress={() => void onSubmit()} loading={isSubmitting} />
    </Screen>
  );
}
