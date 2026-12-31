import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: ["test/live/**", "test/pack/**", "**/node_modules/**"],
    setupFiles: ["test/support/no-network.ts"],
  },
});
