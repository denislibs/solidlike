import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://127.0.0.1:5173', headless: true },
  webServer: {
    command: 'pnpm --filter @flint/example-todomvc build && npx http-server ../../examples/todomvc -p 5173 -s',
    port: 5173,
    reuseExistingServer: true,
    timeout: 60_000
  }
});
