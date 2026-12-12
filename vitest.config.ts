import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: [
      "src/**/*.{test,spec}.{ts,tsx}",
      "src/test/mood-overlap-marker-styles.test.js",
      "src/test/summary-surface-styles.test.js",
    ],
    clearMocks: true,
  },
});
