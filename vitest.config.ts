import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Git-backed integration tests spawn many `git` processes (~250 ms each on
    // Windows) and property-based suites run hundreds of cases; under coverage
    // instrumentation the 5 s default is too tight.
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
