import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      { test: { name: "probe", include: ["tests/probe/**/*.test.ts"], testTimeout: 30_000 } },
      {
        test: { name: "convex", include: ["tests/convex/**/*.test.ts"], environment: "edge-runtime" },
      },
    ],
  },
});
