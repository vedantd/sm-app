import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    headless: true,
    launchOptions: process.env.SM_BROWSER_EXECUTABLE ? {
      executablePath: process.env.SM_BROWSER_EXECUTABLE,
      args: ["--no-sandbox","--disable-dev-shm-usage","--no-zygote"]
    } : undefined,
  },
});
