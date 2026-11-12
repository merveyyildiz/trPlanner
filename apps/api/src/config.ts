import { z } from 'zod';

const DEV_JWT_SECRET = 'dev-only-jwt-secret-change-me-0123456789abcdef';

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z
      .string()
      .min(1)
      .default('postgres://trplanner:trplanner_dev@localhost:5432/trplanner'),
    JWT_SECRET: z.string().min(32).optional(),
    JWT_EXPIRY_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_EXPIRY_DAYS: z.coerce.number().int().positive().default(30),
    PASSWORD_RESET_EXPIRY_MINUTES: z.coerce.number().int().positive().default(15),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    HOST: z.string().default('0.0.0.0'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET is required in production (min 32 characters)',
      });
    }
  });

function loadConfig() {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Crash at startup with a readable message; the logger is not available yet.
    throw new Error(`Invalid environment configuration: ${z.prettifyError(parsed.error)}`);
  }
  const env = parsed.data;
  return {
    nodeEnv: env.NODE_ENV,
    databaseUrl: env.DATABASE_URL,
    // The dev fallback is rejected above for production, so it can never ship.
    jwtSecret: env.JWT_SECRET ?? DEV_JWT_SECRET,
    jwtExpirySeconds: env.JWT_EXPIRY_SECONDS,
    refreshTokenExpiryDays: env.REFRESH_TOKEN_EXPIRY_DAYS,
    passwordResetExpiryMinutes: env.PASSWORD_RESET_EXPIRY_MINUTES,
    port: env.PORT,
    host: env.HOST,
  } as const;
}

export type Config = ReturnType<typeof loadConfig>;
export const config: Config = loadConfig();
