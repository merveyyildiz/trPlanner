import {
  forgotPasswordFormSchema,
  loginFormSchema,
  registerFormSchema,
  resetPasswordFormSchema,
} from '../schemas';

function messagesAt(
  result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } },
  field: string,
): string[] {
  return (result.error?.issues ?? [])
    .filter((issue) => issue.path[0] === field)
    .map((issue) => issue.message);
}

describe('loginFormSchema', () => {
  it('accepts a valid email and password', () => {
    expect(loginFormSchema.safeParse({ email: 'ada@example.com', password: 'x' }).success).toBe(
      true,
    );
  });

  it('rejects an invalid email with a readable message', () => {
    const result = loginFormSchema.safeParse({ email: 'nope', password: 'secret123' });
    expect(result.success).toBe(false);
    expect(messagesAt(result, 'email')).toContain('Geçerli bir e-posta adresi gir.');
  });

  it('rejects an empty password', () => {
    const result = loginFormSchema.safeParse({ email: 'ada@example.com', password: '' });
    expect(result.success).toBe(false);
    expect(messagesAt(result, 'password')).toContain('Şifreni gir.');
  });
});

describe('registerFormSchema', () => {
  const valid = {
    email: 'ada@example.com',
    password: 'long-enough-pw',
    confirmPassword: 'long-enough-pw',
    displayName: 'Ada',
  };

  it('accepts valid input', () => {
    expect(registerFormSchema.safeParse(valid).success).toBe(true);
  });

  it('flags a confirm-password mismatch on the confirmPassword field', () => {
    const result = registerFormSchema.safeParse({ ...valid, confirmPassword: 'different-pw' });
    expect(result.success).toBe(false);
    expect(messagesAt(result, 'confirmPassword')).toContain('Şifreler eşleşmiyor.');
  });

  it('rejects a password shorter than 8 characters', () => {
    const result = registerFormSchema.safeParse({
      ...valid,
      password: 'short',
      confirmPassword: 'short',
    });
    expect(result.success).toBe(false);
    expect(messagesAt(result, 'password')).toContain('En az 8 karakter kullan.');
  });

  it('rejects a password longer than 128 characters', () => {
    const long = 'x'.repeat(129);
    const result = registerFormSchema.safeParse({
      ...valid,
      password: long,
      confirmPassword: long,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a blank or whitespace-only display name', () => {
    for (const displayName of ['', '   ']) {
      const result = registerFormSchema.safeParse({ ...valid, displayName });
      expect(result.success).toBe(false);
      expect(messagesAt(result, 'displayName')).toContain('Adını gir.');
    }
  });

  it('rejects a display name longer than 100 characters', () => {
    const result = registerFormSchema.safeParse({ ...valid, displayName: 'x'.repeat(101) });
    expect(result.success).toBe(false);
  });

  it('rejects an invalid email', () => {
    const result = registerFormSchema.safeParse({ ...valid, email: 'ada@' });
    expect(result.success).toBe(false);
    expect(messagesAt(result, 'email')).toContain('Geçerli bir e-posta adresi gir.');
  });
});

describe('forgotPasswordFormSchema', () => {
  it('accepts a valid email', () => {
    expect(forgotPasswordFormSchema.safeParse({ email: 'ada@example.com' }).success).toBe(true);
  });

  it('rejects an invalid email', () => {
    expect(forgotPasswordFormSchema.safeParse({ email: 'ada' }).success).toBe(false);
  });
});

describe('resetPasswordFormSchema', () => {
  const valid = {
    code: '123456',
    newPassword: 'long-enough-pw',
    confirmPassword: 'long-enough-pw',
  };

  it('accepts a 6-digit code and matching passwords', () => {
    expect(resetPasswordFormSchema.safeParse(valid).success).toBe(true);
  });

  it('keeps a leading zero in the code', () => {
    expect(resetPasswordFormSchema.safeParse({ ...valid, code: '012345' }).success).toBe(true);
  });

  it('rejects codes that are not exactly 6 digits', () => {
    for (const code of ['12345', '1234567', 'abcdef', '12 456', '']) {
      const result = resetPasswordFormSchema.safeParse({ ...valid, code });
      expect(result.success).toBe(false);
      expect(messagesAt(result, 'code')).toContain('E-postandaki 6 haneli kodu gir.');
    }
  });

  it('flags a confirm-password mismatch', () => {
    const result = resetPasswordFormSchema.safeParse({
      ...valid,
      confirmPassword: 'nope-nope-nope',
    });
    expect(result.success).toBe(false);
    expect(messagesAt(result, 'confirmPassword')).toContain('Şifreler eşleşmiyor.');
  });

  it('rejects a new password shorter than 8 characters', () => {
    const result = resetPasswordFormSchema.safeParse({
      ...valid,
      newPassword: 'short',
      confirmPassword: 'short',
    });
    expect(result.success).toBe(false);
    expect(messagesAt(result, 'newPassword')).toContain('En az 8 karakter kullan.');
  });
});
