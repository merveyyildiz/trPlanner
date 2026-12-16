import { z } from 'zod';
import {
  LoginRequest,
  PasswordResetConfirmBody,
  PasswordResetRequestBody,
  RegisterRequest,
} from '@trplanner/shared';

// The shared schemas stay the source of truth for shape and limits; these only swap the
// default zod messages for ones a traveller can act on.
const email = z.email('Geçerli bir e-posta adresi gir.').max(254);
const newPassword = z
  .string()
  .min(8, 'En az 8 karakter kullan.')
  .max(128, 'En fazla 128 karakter kullan.');

export const loginFormSchema = LoginRequest.extend({
  email,
  password: z.string().min(1, 'Şifreni gir.'),
});
export type LoginFormValues = z.infer<typeof loginFormSchema>;

export const registerFormSchema = RegisterRequest.extend({
  email,
  password: newPassword,
  displayName: z.string().trim().min(1, 'Adını gir.').max(100, 'En fazla 100 karakter kullan.'),
  confirmPassword: z.string(),
}).refine((data) => data.confirmPassword === data.password, {
  message: 'Şifreler eşleşmiyor.',
  path: ['confirmPassword'],
});
export type RegisterFormValues = z.infer<typeof registerFormSchema>;

export const forgotPasswordFormSchema = PasswordResetRequestBody.extend({ email });
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;

export const resetPasswordFormSchema = PasswordResetConfirmBody.omit({ email: true })
  .extend({
    code: z.string().regex(/^\d{6}$/, 'E-postandaki 6 haneli kodu gir.'),
    newPassword,
    confirmPassword: z.string(),
  })
  .refine((data) => data.confirmPassword === data.newPassword, {
    message: 'Şifreler eşleşmiyor.',
    path: ['confirmPassword'],
  });
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;
