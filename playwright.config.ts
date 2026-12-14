import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const baseURL = 'http://127.0.0.1:4189/csharp-fundamentals/'
const systemBrowser = '/usr/bin/chromium'
const executablePath =
  process.env.CHROMIUM_PATH || (!process.env.CI && existsSync(systemBrowser) ? systemBrowser : undefined)
export default defineConfig({
  testDir: 'e2e',
  timeout: 45000,
  expect: { timeout: 8000 },
  workers: 2,
  reporter: 'list',
  fullyParallel: true,
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: { executablePath },
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    viewport: { width: 1366, height: 850 },
    trace: 'retain-on-failure',
  },
  webServer: { command: 'node e2e/static.ts', url: baseURL, reuseExistingServer: false },
})
