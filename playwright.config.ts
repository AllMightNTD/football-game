import { defineConfig } from '@playwright/test'

const dev = process.env.TEST_DEV === '1'
const port = dev ? 3311 : 3310
const baseURL = 'http://127.0.0.1:' + port
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  timeout: 35000,
  use: { baseURL, viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
  webServer: {
    command: dev ? 'node server/main.ts --dev --skip-blender' : 'node dist/server/main.js --skip-blender',
    env: { PORT: String(port) },
    url: baseURL,
    reuseExistingServer: false,
  },
})
