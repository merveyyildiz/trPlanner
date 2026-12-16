import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Hash, KeyRound, Lock, MailCheck } from 'lucide-react-native';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useAuth } from '@/features/auth/AuthProvider';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { AuthButton, AuthField, AuthFrame, AuthLink } from '@/features/auth/components/AuthParts';
import { resetPasswordFormSchema, type ResetPasswordFormValues } from '@/features/auth/schemas';
import { Banner } from '@/ui';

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
      <AuthFrame
        icon={KeyRound}
        title="Önce kod iste"
        subtitle="Kodu nereye göndereceğimizi bilmemiz için sıfırlama isteğiyle başla."
        onBack={() => router.back()}
      >
        <AuthButton label="Kod iste" onPress={() => router.replace('/forgot-password')} />
      </AuthFrame>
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
    <AuthFrame
      icon={MailCheck}
      title="Yeni şifre belirle"
      subtitle={`${email} adresine gönderdiğimiz 6 haneli kodu ve yeni şifreni gir.`}
      onBack={() => router.back()}
    >
      <Banner variant="info" message="Bu e-posta ile bir hesap varsa sıfırlama kodunu gönderdik." />
      {apiError !== null ? <Banner variant="error" message={apiError} /> : null}
      <Controller
        control={control}
        name="code"
        render={({ field: { onChange, onBlur, value } }) => (
          <AuthField
            label="6 haneli kod"
            icon={Hash}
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
          <AuthField
            label="Yeni şifre"
            icon={Lock}
            secret
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.newPassword?.message}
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
          <AuthField
            label="Yeni şifre (tekrar)"
            icon={Lock}
            secret
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.confirmPassword?.message}
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={() => void onSubmit()}
          />
        )}
      />
      <AuthButton label="Şifreyi sıfırla" onPress={() => void onSubmit()} loading={isSubmitting} />
      <AuthLink
        label="Kod gelmedi mi? Yeniden iste"
        onPress={() => router.replace('/forgot-password')}
      />
    </AuthFrame>
  );
}
