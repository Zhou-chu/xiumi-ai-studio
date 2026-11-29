import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/preview',
  reporter: 'list',
  workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:5357',
    launchOptions: process.env.PREVIEW_CHROMIUM ? {executablePath: process.env.PREVIEW_CHROMIUM} : {},
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js build --mode preview && node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5357 --strictPort',
    url: 'http://127.0.0.1:5357',
    reuseExistingServer: false,
  },
})
