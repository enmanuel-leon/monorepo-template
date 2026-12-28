import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { z } from 'zod';
import { NODE_ENVIRONMENTS } from '../constants/system.constants.js';
import { STORAGE_PROVIDERS } from '../constants/storage.constants.js';

const CONFIG_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_ENV_PATH = resolve(CONFIG_DIR, '../../../../.env');
const APP_ENV_PATH = resolve(CONFIG_DIR, '../../.env');

function readEnvFile(filePath: string): NodeJS.Dict<string> {
  if (!existsSync(filePath)) {
    return {};
  }
  return parseEnv(readFileSync(filePath, 'utf8'));
}

export function loadEnvironmentVariables(
  targetEnv: NodeJS.ProcessEnv,
  rootEnvPath: string,
  appEnvPath: string,
): void {
  const rootVars = readEnvFile(rootEnvPath);
  const appVars = readEnvFile(appEnvPath);
  const mergedVars = { ...rootVars, ...appVars };
  for (const [key, value] of Object.entries(mergedVars)) {
    if (targetEnv[key] === undefined) {
      targetEnv[key] = value;
    }
  }
}

loadEnvironmentVariables(process.env, ROOT_ENV_PATH, APP_ENV_PATH);

const envSchema = z.object({
  NODE_ENV: z
    .enum([NODE_ENVIRONMENTS.DEVELOPMENT, NODE_ENVIRONMENTS.PRODUCTION, NODE_ENVIRONMENTS.TEST])
    .default(NODE_ENVIRONMENTS.DEVELOPMENT),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('0.0.0.0'),
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:5173')
    .transform((val) => val.split(',').map((origin) => origin.trim())),
  DATABASE_URL: z.string(),
  DATABASE_ADMIN_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url().default('http://localhost:3000'),
  PASSKEY_RP_ID: z.string().optional(),
  STORAGE_PROVIDER: z
    .enum([STORAGE_PROVIDERS.LOCAL, STORAGE_PROVIDERS.S3, STORAGE_PROVIDERS.GCS])
    .default(STORAGE_PROVIDERS.LOCAL),
  STORAGE_BUCKET: z.string().default('local-bucket'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  EMAIL_ENABLED: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .default(false),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
});

export const env = envSchema.parse(process.env);
