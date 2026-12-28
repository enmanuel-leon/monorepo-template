import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvironmentVariables } from '../../src/config/env.js';

describe('Environment variable loading precedence', () => {
  let tempDir: string | null = null;

  afterEach(() => {
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it('applies system env over apps/api/.env and root .env', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'env-precedence-'));
    const rootPath = join(tempDir, 'root.env');
    const appPath = join(tempDir, 'app.env');

    writeFileSync(rootPath, 'ORDER_KEY=root\nROOT_ONLY=root\nSYSTEM_KEY=root\n');
    writeFileSync(appPath, 'ORDER_KEY=app\nAPP_ONLY=app\nSYSTEM_KEY=app\n');

    const targetEnv: NodeJS.ProcessEnv = {
      SYSTEM_KEY: 'system',
    };

    loadEnvironmentVariables(targetEnv, rootPath, appPath);

    expect(targetEnv.ORDER_KEY).toBe('app');
    expect(targetEnv.ROOT_ONLY).toBe('root');
    expect(targetEnv.APP_ONLY).toBe('app');
    expect(targetEnv.SYSTEM_KEY).toBe('system');
  });

  it('ignores missing environment files without throwing', () => {
    const targetEnv: NodeJS.ProcessEnv = { EXISTING_KEY: 'existing' };
    loadEnvironmentVariables(targetEnv, '/nonexistent/root.env', '/nonexistent/app.env');
    expect(targetEnv.EXISTING_KEY).toBe('existing');
    expect(Object.keys(targetEnv)).toEqual(['EXISTING_KEY']);
  });
});
