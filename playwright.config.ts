import { defineConfig } from "@playwright/test";

/** Expects a Convex backend holding tests/ui/fixture.zip. See README.md, "Tests". */
export default defineConfig({
  testDir: "tests/ui",
  timeout: 30_000,
  fullyParallel: true,
  workers: 4,
  reporter: "line",
  use: { baseURL: "http://localhost:4173", trace: "off" },
  webServer: {
    command: "npx vite build && npx vite preview --port 4173",
    url: "http://localhost:4173",
    reuseExistingServer: true,
  },
});
