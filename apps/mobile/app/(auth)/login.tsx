import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowRight,
  Compass,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Navigation,
  ChevronRight,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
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
import { loginFormSchema, type LoginFormValues } from '@/features/auth/schemas';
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

export default function LoginScreen() {
  const { C, styles } = useAuthStyles();
  const router = useRouter();
  const { login } = useAuth();
  const [apiError, setApiError] = useState<string | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setApiError(null);
    const { error } = await login(email, password);
    if (error !== undefined) {
      setApiError(authErrorMessage(error, 'login'));
    }
  });

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          bounces={false}
        >
          {/* Main centered content */}
          <View style={styles.mainContent}>
            {apiError !== null ? (
              <View style={styles.bannerWrap}>
                <Banner variant="error" message={apiError} />
              </View>
            ) : null}

            {/* Brand header */}
            <View style={styles.brandHeader}>
              <View style={styles.logoContainer}>
                <View style={styles.logoCircle}>
                  <Compass size={32} color={C.primary} strokeWidth={1.5} />
                </View>
                <View style={styles.pinBadge}>
                  <Navigation size={12} color={C.onPrimary} fill={C.onPrimary} />
                </View>
              </View>
              <Text variant="displayLarge" style={[styles.brandName, { color: C.primary }]}>
                Wanderlust
              </Text>
              <Text variant="bodyMedium" style={[styles.subtitle, { color: C.onSurfaceVariant }]}>
                Yolculuğuna Kaldığın Yerden Devam Et
              </Text>
            </View>

            {/* Form */}
            <View style={styles.form}>
              {/* Email */}
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: C.onSurface }]}>
                  E-posta veya Kullanıcı Adı
                </Text>
                <Controller
                  control={control}
                  name="email"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <View
                      style={[
                        styles.inputRow,
                        {
                          borderColor: errors.email ? C.error : C.outlineVariant + '80',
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
                        placeholderTextColor={C.onSurfaceVariant + '80'}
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
                <Text style={[styles.label, { color: C.onSurface }]}>Şifre</Text>
                <Controller
                  control={control}
                  name="password"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <View
                      style={[
                        styles.inputRow,
                        {
                          borderColor: errors.password ? C.error : C.outlineVariant + '80',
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
                        placeholder="••••••••••••"
                        placeholderTextColor={C.onSurfaceVariant + '80'}
                        secureTextEntry={!passwordVisible}
                        autoCapitalize="none"
                        autoComplete="current-password"
                        textContentType="password"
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
              </View>

              {/* Remember + Forgot row */}
              <View style={styles.rememberRow}>
                <View style={styles.rememberLeft}>
                  <View style={styles.checkbox} />
                  <Text style={[styles.rememberText, { color: C.onSurfaceVariant }]}>
                    Beni Hatırla
                  </Text>
                </View>
                <Pressable onPress={() => router.push('/forgot-password')}>
                  <Text style={[styles.forgotLink, { color: C.primary }]}>Şifremi Unuttum?</Text>
                </Pressable>
              </View>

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
                <Text variant="labelLarge" style={{ color: C.onPrimary, fontWeight: '600' }}>
                  Giriş Yap
                </Text>
                <ArrowRight size={18} color={C.onPrimary} />
              </Pressable>
            </View>

            {/* Divider */}
            <View style={styles.dividerRow}>
              <View style={[styles.dividerLine, { backgroundColor: C.outlineVariant + '66' }]} />
              <Text
                variant="bodySmall"
                style={[styles.dividerLabel, { color: C.onSurfaceVariant + 'CC' }]}
              >
                veya şununla devam et
              </Text>
              <View style={[styles.dividerLine, { backgroundColor: C.outlineVariant + '66' }]} />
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
          </View>

          {/* Bottom footer */}
          <View
            style={[
              styles.footer,
              {
                backgroundColor: C.surfaceLow + '66',
                borderTopColor: C.outlineVariant + '4D',
              },
            ]}
          >
            <Text variant="bodyMedium" style={{ color: C.onSurfaceVariant }}>
              Henüz bir hesabın yok mu?
            </Text>
            <Pressable onPress={() => router.push('/register')} style={styles.footerLink}>
              <Text variant="labelMedium" style={{ color: C.primary, fontWeight: '700' }}>
                Kayıt Ol
              </Text>
              <ChevronRight size={14} color={C.primary} />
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
      backgroundColor: C.surface,
    },
    flex: {
      flex: 1,
    },
    scrollContent: {
      flexGrow: 1,
    },
    mainContent: {
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: 20,
      paddingBottom: 8,
    },
    bannerWrap: {
      marginBottom: 16,
    },
    brandHeader: {
      alignItems: 'center',
      marginBottom: 24,
    },
    logoContainer: {
      position: 'relative',
      marginBottom: 12,
    },
    logoCircle: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: C.surfaceLow,
      borderWidth: 1,
      borderColor: C.outlineVariant + '80',
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: C.primary,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.12,
      shadowRadius: 20,
      elevation: 6,
    },
    pinBadge: {
      position: 'absolute',
      bottom: -2,
      right: -2,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: C.primary,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: C.surfaceLowest,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 3,
    },
    brandName: {
      fontWeight: '800',
      letterSpacing: -0.6,
      marginBottom: 4,
    },
    subtitle: {
      textAlign: 'center',
      maxWidth: 260,
    },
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
      paddingLeft: 4,
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 48,
      borderRadius: 12,
      borderWidth: 1,
      backgroundColor: C.surfaceLow + 'B3',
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
    rememberRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
      paddingTop: 4,
    },
    rememberLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    checkbox: {
      width: 16,
      height: 16,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: C.outline,
      backgroundColor: C.surfaceLowest,
    },
    rememberText: {
      fontFamily: 'Inter_400Regular',
      fontSize: 12,
      lineHeight: 18,
    },
    forgotLink: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
    },
    ctaButton: {
      height: 48,
      borderRadius: 9999,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginTop: 8,
      shadowColor: C.primary,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.32,
      shadowRadius: 20,
      elevation: 8,
    },
    dividerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginVertical: 16,
      gap: 12,
    },
    dividerLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
    },
    dividerLabel: {
      textAlign: 'center',
    },
    socialRow: {
      flexDirection: 'row',
      gap: 12,
    },
    socialButton: {
      flex: 1,
      height: 48,
      borderRadius: 12,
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
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingVertical: 20,
      paddingHorizontal: 20,
      borderTopWidth: 1,
    },
    footerLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      marginLeft: 4,
    },
  });

function useAuthStyles() {
  const theme = useTheme();
  return useMemo(() => {
    const C = authColors(theme);
    return { C, styles: makeStyles(C) };
  }, [theme]);
}
