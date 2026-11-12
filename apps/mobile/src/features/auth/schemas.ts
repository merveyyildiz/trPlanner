import { z } from 'zod';
import {
  LoginRequest,
  PasswordResetConfirmBody,
  PasswordResetRequestBody,
  RegisterRequest,
} from '@trplanner/shared';

// The shared schemas stay the source of truth for shape and limits; these only swap the
// default zod messages for ones a traveller can act on.
const email = z.email('Enter a valid email address.').max(254);
const newPassword = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(128, 'Use at most 128 characters.');

export const loginFormSchema = LoginRequest.extend({
  email,
  password: z.string().min(1, 'Enter your password.'),
});
export type LoginFormValues = z.infer<typeof loginFormSchema>;

export const registerFormSchema = RegisterRequest.extend({
  email,
  password: newPassword,
  displayName: z.string().trim().min(1, 'Enter your name.').max(100, 'Use at most 100 characters.'),
  confirmPassword: z.string(),
}).refine((data) => data.confirmPassword === data.password, {
  message: 'Passwords do not match.',
  path: ['confirmPassword'],
});
export type RegisterFormValues = z.infer<typeof registerFormSchema>;

export const forgotPasswordFormSchema = PasswordResetRequestBody.extend({ email });
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;

export const resetPasswordFormSchema = PasswordResetConfirmBody.omit({ email: true })
  .extend({
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your email.'),
    newPassword,
    confirmPassword: z.string(),
  })
  .refine((data) => data.confirmPassword === data.newPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;
