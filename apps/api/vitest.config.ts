import { defineConfig } from 'vitest/config';

try {
  process.loadEnvFile('.env');
} catch {
  // Ignored in environments where .env is not present (e.g. CI)
}

function resolveTestDatabaseUrl(): string {
  const fallback =
    'postgresql://postgres:postgres@localhost:5432/app_template_test_db?schema=public';

  if (process.env.TEST_DATABASE_URL) {
    return process.env.TEST_DATABASE_URL;
  }

  let sourceDatabaseUrl = process.env.DATABASE_URL;
  if (process.env.DATABASE_ADMIN_URL) {
    sourceDatabaseUrl = process.env.DATABASE_ADMIN_URL;
  }

  if (!sourceDatabaseUrl) {
    return fallback;
  }

  try {
    const parsed = new URL(sourceDatabaseUrl);
    parsed.pathname = '/app_template_test_db';
    return parsed.toString();
  } catch {
    return fallback;
  }
}

const testDbUrl = resolveTestDatabaseUrl();

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./tests/setup/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testDbUrl,
      DATABASE_ADMIN_URL: testDbUrl,
      BETTER_AUTH_SECRET: 'test-super-secret-key-32-chars-min-length',
      BETTER_AUTH_URL: 'http://localhost:3000',
      EMAIL_ENABLED: 'false',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'html'],
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/tests/**',
        'prisma/**',
        'src/server.ts',
        'src/constants/**',
      ],
    },
  },
});
