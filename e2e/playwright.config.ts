import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT = 3199;

/** Starts its own server with a throwaway database, so real campaigns are never touched. */
export default defineConfig({
  testDir: '.',
  testMatch: '*.e2e.ts',
  outputDir: '../test-results',
  timeout: 30_000,
  expect: { timeout: 6_000 },
  workers: 2,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1366, height: 900 }, actionTimeout: 6_000, screenshot: 'only-on-failure', trace: 'off' },
  webServer: {
    command: 'node --import tsx server/index.ts',
    cwd: resolve(import.meta.dirname, '..'),
    url: `http://localhost:${PORT}/api/health`,
    env: { PORT: String(PORT), DATABASE_FILE: join(mkdtempSync(join(tmpdir(), 'night-shift-e2e-')), 'rooms.db') },
  },
});
