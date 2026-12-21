import {defineConfig} from '@playwright/test';
import {randomBytes} from 'node:crypto';

process.env.BONBON_MOCK_INBOX_KEY ||= randomBytes(32).toString('hex');

export default defineConfig({
  testDir: './tests/e2e',
  use: {baseURL: 'http://127.0.0.1:4101'},
  webServer: [
    {command: 'npm run dev -w @bonbon/api', url: 'http://127.0.0.1:4100/v1/health/ready', timeout: 120000},
    {command: 'npm run dev -w @bonbon/web', url: 'http://127.0.0.1:4101', timeout: 120000},
  ],
});
