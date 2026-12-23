import { defineConfig } from '@playwright/test'

const webServerEnv: Record<string, string> = {}
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined) {
    webServerEnv[key] = value
  }
}
webServerEnv.VITE_MAPBOX_PUBLIC_TOKEN = ''

export default defineConfig({
  testDir: 'tests/e2e',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    browserName: 'chromium',
  },
  webServer: {
    command: 'npm run dev:client -- -- --host 127.0.0.1 --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: false,
    env: webServerEnv,
  },
})
