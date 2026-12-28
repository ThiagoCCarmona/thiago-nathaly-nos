import { APP_DOMAIN } from '@nos/shared';
import { z } from 'zod';

const DEV_SESSION_SECRET = 'dev-only-session-secret-minimum-32-chars';
const DEV_ENCRYPTION_KEY = 'dev-only-encryption-key-minimum-32-chars';
const DEV_DATABASE_URL = 'postgresql://nos:nos@localhost:5432/nos';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_GOOGLE_REDIRECT_URI = `https://${APP_DOMAIN}/api/calendar/google/callback`;

const optionalNonEmptyString = z
  .string()
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_URL: z.string().url().default(`https://${APP_DOMAIN}`),
    DATABASE_URL: optionalNonEmptyString,
    SESSION_SECRET: optionalNonEmptyString,
    ENCRYPTION_KEY: optionalNonEmptyString,
    UPLOAD_DIR: z.string().min(1).default('/app/uploads'),
    SEED_THIAGO_PASSWORD: optionalNonEmptyString,
    SEED_NATHALY_PASSWORD: optionalNonEmptyString,
    ANDROID_ASSETLINKS_JSON: optionalNonEmptyString.refine(
      (value) => {
        if (value === undefined) return true;
        try {
          JSON.parse(value);
          return true;
        } catch {
          return false;
        }
      },
      { message: 'ANDROID_ASSETLINKS_JSON must be valid JSON' },
    ),
    VAPID_PUBLIC_KEY: optionalNonEmptyString,
    VAPID_PRIVATE_KEY: optionalNonEmptyString,
    VAPID_SUBJECT: optionalNonEmptyString,
    OWNTRACKS_TOKEN_THIAGO: optionalNonEmptyString,
    OWNTRACKS_TOKEN_NATHALY: optionalNonEmptyString,
    GEMINI_API_KEY: optionalNonEmptyString,
    GEMINI_MODEL: optionalNonEmptyString,
    GOOGLE_CLIENT_ID: optionalNonEmptyString,
    GOOGLE_CLIENT_SECRET: optionalNonEmptyString,
    GOOGLE_REDIRECT_URI: optionalNonEmptyString.refine(
      (value) => {
        if (value === undefined) return true;
        try {
          const parsed = new URL(value);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'GOOGLE_REDIRECT_URI must be a valid http(s) URL' },
    ),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (!data.DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required in production',
        });
      }
      if (!data.SESSION_SECRET || data.SESSION_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message: 'SESSION_SECRET must be at least 32 characters in production',
        });
      }
      if (!data.ENCRYPTION_KEY || data.ENCRYPTION_KEY.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ENCRYPTION_KEY'],
          message: 'ENCRYPTION_KEY must be at least 32 characters in production',
        });
      }
    }
  });

export interface AppEnv {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  APP_URL: string;
  DATABASE_URL: string;
  SESSION_SECRET: string;
  ENCRYPTION_KEY: string;
  UPLOAD_DIR: string;
  SEED_THIAGO_PASSWORD?: string;
  SEED_NATHALY_PASSWORD?: string;
  ANDROID_ASSETLINKS_JSON?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  OWNTRACKS_TOKEN_THIAGO?: string;
  OWNTRACKS_TOKEN_NATHALY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI: string;
}

/**
 * Validates and normalizes environment variables.
 * Fails fast in production if DATABASE_URL, SESSION_SECRET, or ENCRYPTION_KEY are missing or weak.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  return {
    NODE_ENV: data.NODE_ENV,
    PORT: data.PORT,
    APP_URL: data.APP_URL,
    DATABASE_URL: data.DATABASE_URL ?? DEV_DATABASE_URL,
    SESSION_SECRET: data.SESSION_SECRET ?? DEV_SESSION_SECRET,
    ENCRYPTION_KEY: data.ENCRYPTION_KEY ?? DEV_ENCRYPTION_KEY,
    UPLOAD_DIR: data.UPLOAD_DIR,
    SEED_THIAGO_PASSWORD: data.SEED_THIAGO_PASSWORD,
    SEED_NATHALY_PASSWORD: data.SEED_NATHALY_PASSWORD,
    ANDROID_ASSETLINKS_JSON: data.ANDROID_ASSETLINKS_JSON,
    VAPID_PUBLIC_KEY: data.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: data.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: data.VAPID_SUBJECT,
    OWNTRACKS_TOKEN_THIAGO: data.OWNTRACKS_TOKEN_THIAGO,
    OWNTRACKS_TOKEN_NATHALY: data.OWNTRACKS_TOKEN_NATHALY,
    GEMINI_API_KEY: data.GEMINI_API_KEY,
    GEMINI_MODEL: data.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
    GOOGLE_CLIENT_ID: data.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: data.GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI: data.GOOGLE_REDIRECT_URI ?? DEFAULT_GOOGLE_REDIRECT_URI,
  };
}
