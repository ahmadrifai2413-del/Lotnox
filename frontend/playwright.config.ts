import { defineConfig, devices } from "@playwright/test";

const url = "http://127.0.0.1:3080";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: url, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome", trace: "retain-on-failure" },
  webServer: {
    command: "pnpm dev --hostname 127.0.0.1 --port 3080",
    url,
    timeout: 90_000,
    reuseExistingServer: !process.env.CI,
    env: { NEXT_PUBLIC_APP_MODE: "mock", NEXT_PUBLIC_DEFAULT_MARKET_TAB: "perp", NEXT_TELEMETRY_DISABLED: "1" },
  },
});
