import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: process.env.APP_BASE_URL ?? "http://localhost:3000",
    // The Connect flow displays a bearer token.
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.CI ? {
    command: "npm run start",
    url: "http://localhost:3000",
    reuseExistingServer: false,
  } : undefined,
});
