import { defineConfig } from "vitest/config";

// Packaging check (`npm run test:pack`): builds (npm pack's prepack), starts the built binary,
// packs the tarball, installs it into a temp project (npm registry access for its dependencies)
// and lists the tools through npx. It never contacts gameuidatabase.com. Kept out of `npm test`,
// which only calls tools through the in-memory seam.
export default defineConfig({
  test: {
    include: ["test/pack/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 300_000,
  },
});
