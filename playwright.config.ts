import {defineConfig} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// Worker processes and both servers inherit these values.
process.env.BONBON_MOCK_INBOX_KEY ||= randomBytes(32).toString('hex');
process.env.MOCK_PAYMENT_WEBHOOK_SECRET ||= randomBytes(32).toString('hex'); // the suite signs its own gateway callbacks
process.env.BONBON_E2E_BUDGET ||= join(mkdtempSync(join(tmpdir(), 'bonbon-e2e-')), 'auth-budget.json');

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1, // one API process and one login budget (tests/e2e/auth-budget.ts)
  timeout: 90_000,
  expect: {timeout: 20_000}, // the dev server compiles each page on its first visit
  use: {baseURL: 'http://127.0.0.1:4101'},
  webServer: [
    {command: 'npm run build -w @bonbon/api && node tests/e2e/api-server.cjs', url: 'http://127.0.0.1:4100/v1/health/ready', timeout: 120000},
    {command: 'npm run dev -w @bonbon/web', url: 'http://127.0.0.1:4101', timeout: 120000},
  ],
});
