import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results/vercel-preview',
  reporter: 'list',
  workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:5357',
    launchOptions: process.env.PREVIEW_CHROMIUM ? {executablePath: process.env.PREVIEW_CHROMIUM} : {},
  },
  webServer: {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    command: 'node node_modules/vite/bin/vite.js build --mode preview --outDir .cache/vercel-preview && node node_modules/vite/bin/vite.js preview --outDir .cache/vercel-preview --host 127.0.0.1 --port 5357 --strictPort',
    url: 'http://127.0.0.1:5357',
    reuseExistingServer: false,
  },
})
