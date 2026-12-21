import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        // Against a real Actual server in a container (Docker needed).
        // Each test file runs in its own child process (the `forks`
        // pool, isolated), which matters: Actual's library holds one
        // budget per process, and the adapter lets a process serve one
        // connection only.
        test: {
          name: "e2e",
          include: ["test/**/*.test.ts"],
          globalSetup: ["test/global-setup.ts"],
          // As a deployment runs Actual's library (test/README.md).
          env: { NODE_ENV: "production" },
          pool: "forks",
          isolate: true,
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
