import { defineConfig, devices } from "@playwright/test";
import { appEnv, appUrl, storageUrl, workerCount } from "./e2e/blog/environment";

const appPort = new URL(appUrl).port;

export default defineConfig({
  testDir: "./e2e/blog",
  globalSetup: "./e2e/blog/prepare-database.ts",
  fullyParallel: true,
  workers: workerCount,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: { baseURL: appUrl, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    {
      command: "node e2e/blog/object-storage-server.mjs",
      env: { PORT: new URL(storageUrl).port },
      url: storageUrl,
      reuseExistingServer: false,
    },
    {
      // 前回の実行で保存した公開記事の cache を、作り直した DB に対して返さないようにする
      command: `rm -rf .next/cache/fetch-cache && pnpm exec next build && pnpm exec next start -H 127.0.0.1 -p ${appPort}`,
      env: appEnv,
      url: `${appUrl}/about`,
      timeout: 240_000,
      reuseExistingServer: false,
    },
  ],
  projects: [
    {
      name: "pc",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "phone",
      use: { ...devices["Pixel 5"], viewport: { width: 390, height: 844 } },
    },
  ],
});
