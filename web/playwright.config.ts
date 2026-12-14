import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:18082',
    headless: true,
  },
  webServer: {
    command: 'rm -f /tmp/bimbel-e2e.db* && BIMBEL_DB=/tmp/bimbel-e2e.db BIMBEL_ADDR=127.0.0.1:18082 ../bimbel',
    url: 'http://127.0.0.1:18082/api/health',
    reuseExistingServer: false,
    timeout: 15_000,
  },
})
