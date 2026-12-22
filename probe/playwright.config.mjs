import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: process.env.ANNEAL_TESTS,
  outputDir: `${process.env.ANNEAL_TESTS}/out`,
  timeout: 60_000,
  workers: 1,
  retries: 0,
  reporter: "line",
  use: { headless: true, viewport: { width: 1280, height: 800 } },
});
