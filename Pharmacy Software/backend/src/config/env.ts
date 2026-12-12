import 'dotenv/config';
import { z } from 'zod';

/* The only place `process.env` is read. Validated at boot with Zod so the process exits non-zero on invalid/missing configuration rather than failing unpredictably later. */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.union([z.coerce.number().int().positive(), z.string()]).default(4100),

  DATABASE_URL: z.string().default('postgresql://postgres:admin123@localhost:5432/pharmacy_db?schema=public'),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),

  JWT_ACCESS_SECRET: z.string().min(16).default('db77ef97d6b6ab1d61fad6d37cd6ef45ad4fb5c23e7c6858aa49d6e4a34d6453'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_SECRET: z.string().min(16).default('0b8d1cab024914f6db2235e06a2b366c36bafc4e7041af4f2bf3e5651f22ff53'),
  JWT_REFRESH_TTL: z.string().default('30d'),
  COOKIE_DOMAIN: z.string().default('localhost'),

  CORS_ALLOWED_ORIGINS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),

  SUPER_ADMIN_EMAIL: z.string().email().optional(),
  SUPER_ADMIN_BOOTSTRAP_PASSWORD: z.string().optional(),

  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),

  HMS_BACKEND_URL: z.string().default('http://localhost:4000/api/v1'),
  HMS_SYNC_INTERVAL_MS: z.coerce.number().int().min(20_000).max(300_000).default(60_000),
  HMS_SYNC_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(30_000).default(10_000),
  INTERNAL_BRIDGE_SECRET: z.string().default('chss_bridge_shared_secret_2026_secure'),
});

function loadEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('❌ Invalid environment configuration:');
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`
    );
    for (const msg of issues) {
      console.error(`  - ${msg}`);
    }
    throw new Error(`Invalid environment configuration: ${issues.join('; ')}`);
  }
  return parsed.data;
}

export const env = loadEnv();
export type Env = typeof env;
