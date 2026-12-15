import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowLeft,
  CheckCircle,
  Circle,
  Compass,
  Eye,
  EyeOff,
  HelpCircle,
  Lock,
  Mail,
  Rocket,
  User,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useAuth } from '@/features/auth/AuthProvider';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { registerFormSchema, type RegisterFormValues } from '@/features/auth/schemas';
import { authColors, type AuthColors } from '@/features/auth/auth-colors';
import { Banner, Text, useTheme } from '@/ui';

function GoogleLogo() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.4 9 5 12 5z"
        fill="#EA4335"
      />
      <Path
        d="M23.5 12.3c0-.8-.1-1.7-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z"
        fill="#4285F4"
      />
      <Path
        d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 12.3 0 15.1c0 2.8.7 5.4 1.9 7.8l3.7-2.9c-.2-.8-.4-1.6-.4-2.4z"
        fill="#FBBC05"
      />
      <Path
        d="M12 23.5c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.4-6.4-5.2L1.9 16.5C3.7 20.4 7.5 23.5 12 23.5z"
        fill="#34A853"
      />
    </Svg>
  );
}

function AppleLogo() {
  const { C } = useAuthStyles();
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill={C.onSurface}>
      <Path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.89c.62-.75 1.04-1.8.92-2.89-.9.04-2 .6-2.64 1.36-.57.65-1.06 1.73-.93 2.78 1.01.08 2.03-.5 2.65-1.25z" />
    </Svg>
  );
}

function PasswordStrengthPill({ met, label }: { met: boolean; label: string }) {
  const { C, styles } = useAuthStyles();
  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: met ? C.secondaryContainer + '66' : C.surfaceContainer,
          borderColor: met ? C.secondary + '33' : C.outlineVariant + '66',
        },
      ]}
    >
      {met ? (
        <CheckCircle size={13} color={C.onSecondaryContainer} fill={C.onSecondaryContainer} />
      ) : (
        <Circle size={13} color={C.onSurfaceVariant} />
      )}
      <Text style={[styles.pillText, { color: met ? C.onSecondaryContainer : C.onSurfaceVariant }]}>
        {label}
      </Text>
    </View>
  );
}

export default function RegisterScreen() {
  const { C, styles } = useAuthStyles();
  const router = useRouter();
  const { register } = useAuth();
  const [apiError, setApiError] = useState<string | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { displayName: '', email: '', password: '', confirmPassword: '' },
  });

  const passwordValue = watch('password');

  // Mirror password → confirmPassword so the schema refinement passes without a visible field
  useEffect(() => {
    setValue('confirmPassword', passwordValue);
  }, [passwordValue, setValue]);

  const hasMinLength = passwordValue.length >= 8;
  const hasDigit = /\d/.test(passwordValue);
  const hasSpecial = /[^a-zA-Z0-9]/.test(passwordValue);

  const strengthLabel = hasMinLength && hasDigit && hasSpecial ? 'Güvenli' : undefined;

  const onSubmit = handleSubmit(async ({ email, password, displayName }) => {
    setApiError(null);
    const { error } = await register(email, password, displayName);
    if (error !== undefined) {
      setApiError(authErrorMessage(error, 'register'));
    }
  });

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Custom header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.headerButton}
            accessibilityLabel="Geri dön"
          >
            <ArrowLeft size={20} color={C.onSurface} />
          </Pressable>
          <View style={styles.headerBrand}>
            <View style={styles.brandDot} />
            <Text style={[styles.headerTitle, { color: C.primary }]}>Wanderlust</Text>
          </View>
          <Pressable style={styles.headerButton} accessibilityLabel="Yardım">
            <HelpCircle size={20} color={C.onSurfaceVariant} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {apiError !== null ? (
            <View style={styles.bannerWrap}>
              <Banner variant="error" message={apiError} />
            </View>
          ) : null}

          {/* Hero */}
          <View style={styles.hero}>
            <View style={styles.badge}>
              <Compass size={16} color={C.primary} fill={C.primary} strokeWidth={0} />
              <Text style={[styles.badgeText, { color: C.primary }]}>YENİ YOLCULUK</Text>
            </View>
            <Text variant="displayMedium" style={styles.heroTitle}>
              Yeni Bir Maceraya Başla
            </Text>
            <Text variant="bodyMedium" style={{ color: C.onSurfaceVariant, lineHeight: 22 }}>
              Wanderlust ile hayalindeki seyahatleri planla ve keşfet.
            </Text>
          </View>

          {/* Form */}
          <View style={styles.form}>
            {/* Name */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: C.onSurfaceVariant }]}>Ad Soyad</Text>
              <Controller
                control={control}
                name="displayName"
                render={({ field: { onChange, onBlur, value } }) => (
                  <View
                    style={[
                      styles.inputRow,
                      {
                        borderColor: errors.displayName ? C.error : C.outlineVariant + '99',
                      },
                    ]}
                  >
                    <View style={styles.inputIcon}>
                      <User size={20} color={C.onSurfaceVariant} />
                    </View>
                    <TextInput
                      value={value}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      placeholder="Örn. Ece Demir"
                      placeholderTextColor={C.outline}
                      autoCapitalize="words"
                      autoComplete="name"
                      textContentType="name"
                      returnKeyType="next"
                      style={[styles.inputText, { color: C.onSurface }]}
                    />
                  </View>
                )}
              />
              {errors.displayName?.message ? (
                <Text variant="bodySmall" tone="danger">
                  {errors.displayName.message}
                </Text>
              ) : null}
            </View>

            {/* Email */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: C.onSurfaceVariant }]}>E-posta</Text>
              <Controller
                control={control}
                name="email"
                render={({ field: { onChange, onBlur, value } }) => (
                  <View
                    style={[
                      styles.inputRow,
                      {
                        borderColor: errors.email ? C.error : C.outlineVariant + '99',
                      },
                    ]}
                  >
                    <View style={styles.inputIcon}>
                      <Mail size={20} color={C.onSurfaceVariant} />
                    </View>
                    <TextInput
                      value={value}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      placeholder="ornek@wanderlust.com"
                      placeholderTextColor={C.outline}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="email-address"
                      autoComplete="email"
                      textContentType="emailAddress"
                      returnKeyType="next"
                      style={[styles.inputText, { color: C.onSurface }]}
                    />
                  </View>
                )}
              />
              {errors.email?.message ? (
                <Text variant="bodySmall" tone="danger">
                  {errors.email.message}
                </Text>
              ) : null}
            </View>

            {/* Password */}
            <View style={styles.fieldGroup}>
              <View style={styles.passwordLabelRow}>
                <Text style={[styles.label, { color: C.onSurfaceVariant }]}>Şifre</Text>
                {strengthLabel !== undefined ? (
                  <View style={styles.strengthBadge}>
                    <View style={[styles.strengthDot, { backgroundColor: C.tertiary }]} />
                    <Text style={[styles.strengthText, { color: C.tertiary }]}>
                      {strengthLabel}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Controller
                control={control}
                name="password"
                render={({ field: { onChange, onBlur, value } }) => (
                  <View
                    style={[
                      styles.inputRow,
                      {
                        borderColor: errors.password ? C.error : C.outlineVariant + '99',
                      },
                    ]}
                  >
                    <View style={styles.inputIcon}>
                      <Lock size={20} color={C.onSurfaceVariant} />
                    </View>
                    <TextInput
                      value={value}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      secureTextEntry={!passwordVisible}
                      autoCapitalize="none"
                      autoComplete="new-password"
                      textContentType="newPassword"
                      returnKeyType="done"
                      onSubmitEditing={() => void onSubmit()}
                      style={[styles.inputText, { color: C.onSurface, paddingRight: 48 }]}
                    />
                    <Pressable
                      onPress={() => setPasswordVisible((v) => !v)}
                      hitSlop={8}
                      style={styles.eyeButton}
                      accessibilityLabel={passwordVisible ? 'Şifreyi gizle' : 'Şifreyi göster'}
                    >
                      {passwordVisible ? (
                        <EyeOff size={20} color={C.onSurfaceVariant} />
                      ) : (
                        <Eye size={20} color={C.onSurfaceVariant} />
                      )}
                    </Pressable>
                  </View>
                )}
              />
              {errors.password?.message ? (
                <Text variant="bodySmall" tone="danger">
                  {errors.password.message}
                </Text>
              ) : null}

              {/* Strength pills */}
              <View style={styles.pillRow}>
                <PasswordStrengthPill met={hasMinLength} label="Min. 8 karakter" />
                <PasswordStrengthPill met={hasDigit} label="1 Rakam" />
                <PasswordStrengthPill met={hasSpecial} label="Özel simge" />
              </View>
            </View>

            {/* Terms checkbox */}
            <Pressable
              onPress={() => setTermsAccepted((v) => !v)}
              style={styles.termsRow}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: termsAccepted }}
            >
              <View
                style={[
                  styles.termsCheckbox,
                  {
                    backgroundColor: termsAccepted ? C.primary : C.surfaceLowest,
                    borderColor: termsAccepted ? C.primary : C.outlineVariant,
                  },
                ]}
              >
                {termsAccepted ? (
                  <CheckCircle size={12} color={C.onPrimary} fill={C.onPrimary} />
                ) : null}
              </View>
              <Text style={[styles.termsText, { color: C.onSurfaceVariant }]}>
                <Text style={[styles.termsLink, { color: C.onSurface }]}>Kullanım Koşulları</Text>
                {' ve '}
                <Text style={[styles.termsLink, { color: C.onSurface }]}>Gizlilik Politikası</Text>
                {"'nı okudum ve kabul ediyorum."}
              </Text>
            </Pressable>

            {/* CTA */}
            <Pressable
              onPress={() => void onSubmit()}
              disabled={isSubmitting}
              style={({ pressed }) => [
                styles.ctaButton,
                {
                  backgroundColor: C.primary,
                  opacity: pressed ? 0.92 : isSubmitting ? 0.6 : 1,
                },
              ]}
            >
              <Text variant="labelLarge" style={{ color: C.onPrimary, fontWeight: '700' }}>
                Hesap Oluştur
              </Text>
              <Rocket size={20} color={C.onPrimary} fill={C.onPrimary} />
            </Pressable>
          </View>

          {/* Divider */}
          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: C.outlineVariant + '80' }]} />
            <Text style={[styles.dividerLabel, { color: C.outline }]}>VEYA ŞUNUNLA HESAP AÇ</Text>
            <View style={[styles.dividerLine, { backgroundColor: C.outlineVariant + '80' }]} />
          </View>

          {/* Social buttons */}
          <View style={styles.socialRow}>
            <Pressable
              style={({ pressed }) => [
                styles.socialButton,
                {
                  borderColor: C.outlineVariant + '99',
                  backgroundColor: pressed ? C.surfaceLow : C.surfaceLowest,
                },
              ]}
            >
              <GoogleLogo />
              <Text style={[styles.socialLabel, { color: C.onSurface }]}>Google</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.socialButton,
                {
                  borderColor: C.outlineVariant + '99',
                  backgroundColor: pressed ? C.surfaceLow : C.surfaceLowest,
                },
              ]}
            >
              <AppleLogo />
              <Text style={[styles.socialLabel, { color: C.onSurface }]}>Apple</Text>
            </Pressable>
          </View>

          {/* Footer */}
          <View style={[styles.footer, { borderTopColor: C.outlineVariant + '4D' }]}>
            <Text variant="bodyMedium" style={{ color: C.onSurfaceVariant }}>
              Zaten bir hesabın var mı?
            </Text>
            <Pressable onPress={() => router.replace('/login')}>
              <Text variant="labelMedium" style={{ color: C.primary, fontWeight: '700' }}>
                {' Giriş Yap'}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (C: AuthColors) =>
  StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: C.surfaceLowest,
    },
    flex: {
      flex: 1,
    },
    scrollContent: {
      paddingHorizontal: 20,
      paddingBottom: 24,
    },
    bannerWrap: {
      marginBottom: 12,
    },
    // Header
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      height: 56,
      paddingHorizontal: 20,
    },
    headerButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: C.surfaceLow,
      borderWidth: 1,
      borderColor: C.outlineVariant + '4D',
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerBrand: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    brandDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: C.primary,
    },
    headerTitle: {
      fontWeight: '800',
      fontSize: 18,
      lineHeight: 24,
      letterSpacing: -0.2,
    },
    // Hero
    hero: {
      gap: 6,
      marginBottom: 24,
      paddingTop: 8,
    },
    badge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderRadius: 9999,
      backgroundColor: C.surfaceHigh,
      borderWidth: 1,
      borderColor: C.outlineVariant + '80',
      paddingHorizontal: 12,
      paddingVertical: 6,
      marginBottom: 8,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 3,
      elevation: 1,
    },
    badgeText: {
      fontWeight: '700',
      fontSize: 11,
      lineHeight: 16,
      letterSpacing: 1.2,
    },
    heroTitle: {
      fontWeight: '800',
      letterSpacing: -0.3,
    },
    // Form
    form: {
      gap: 16,
    },
    fieldGroup: {
      gap: 6,
    },
    label: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 13,
      lineHeight: 18,
      letterSpacing: 0.01,
      fontWeight: '600',
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 48,
      borderRadius: 18,
      borderWidth: 1,
      backgroundColor: C.surfaceLow,
      overflow: 'hidden',
    },
    inputIcon: {
      paddingLeft: 16,
      justifyContent: 'center',
    },
    inputText: {
      flex: 1,
      height: 48,
      paddingLeft: 12,
      paddingRight: 16,
      fontFamily: 'Inter_400Regular',
      fontSize: 14,
      lineHeight: 22,
    },
    eyeButton: {
      position: 'absolute',
      right: 14,
      padding: 4,
    },
    passwordLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    strengthBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    strengthDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    strengthText: {
      fontWeight: '700',
      fontSize: 11,
      lineHeight: 16,
    },
    pillRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      paddingTop: 6,
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 9999,
      borderWidth: 1,
    },
    pillText: {
      fontSize: 10,
      fontWeight: '700',
      lineHeight: 14,
    },
    // Terms
    termsRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      paddingTop: 8,
    },
    termsCheckbox: {
      width: 16,
      height: 16,
      borderRadius: 4,
      borderWidth: 1.5,
      marginTop: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    termsText: {
      flex: 1,
      fontSize: 12,
      lineHeight: 18,
    },
    termsLink: {
      fontWeight: '600',
      textDecorationLine: 'underline',
    },
    // CTA
    ctaButton: {
      height: 52,
      borderRadius: 9999,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginTop: 8,
      shadowColor: C.primary,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.35,
      shadowRadius: 24,
      elevation: 8,
    },
    // Divider
    dividerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginVertical: 24,
      gap: 12,
    },
    dividerLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
    },
    dividerLabel: {
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 1,
      textAlign: 'center',
    },
    // Social
    socialRow: {
      flexDirection: 'row',
      gap: 12,
    },
    socialButton: {
      flex: 1,
      height: 48,
      borderRadius: 20,
      borderWidth: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      shadowColor: '#1E2A4A',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.04,
      shadowRadius: 8,
      elevation: 2,
    },
    socialLabel: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
    },
    // Footer
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 32,
      paddingTop: 16,
      borderTopWidth: 1,
    },
  });

function useAuthStyles() {
  const theme = useTheme();
  return useMemo(() => {
    const C = authColors(theme);
    return { C, styles: makeStyles(C) };
  }, [theme]);
}
