import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { KeyRound, Mail } from 'lucide-react-native';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { apiClient } from '@/api/client';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { AuthButton, AuthField, AuthFrame, AuthLink } from '@/features/auth/components/AuthParts';
import { forgotPasswordFormSchema, type ForgotPasswordFormValues } from '@/features/auth/schemas';
import { Banner } from '@/ui';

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
    <AuthFrame
      icon={KeyRound}
      title="Şifreni mi unuttun?"
      subtitle="Kayıt olduğun e-posta adresini gir, sana 6 haneli bir kod gönderelim."
      onBack={() => router.back()}
    >
      {apiError !== null ? <Banner variant="error" message={apiError} /> : null}
      <Controller
        control={control}
        name="email"
        render={({ field: { onChange, onBlur, value } }) => (
          <AuthField
            label="E-posta"
            icon={Mail}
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
      <AuthButton label="Kod gönder" onPress={() => void onSubmit()} loading={isSubmitting} />
      <AuthLink label="Girişe dön" onPress={() => router.back()} />
    </AuthFrame>
  );
}
