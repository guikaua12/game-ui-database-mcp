import { defineConfig } from "vitest/config";

// Opt-in smoke tests against the REAL site (`npm run test:live`). Requests go through
// test/support/live-guard.ts (machine-wide lock, >= 3 s spacing). Keep them few.
export default defineConfig({
  test: {
    include: ["test/live/**/*.live.test.ts"],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
