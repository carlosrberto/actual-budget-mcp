import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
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
          include: ["test/e2e/**/*.test.ts"],
          globalSetup: ["test/global-setup.ts"],
          // As a deployment runs Actual's library (test/README.md).
          env: { NODE_ENV: "production" },
          pool: "forks",
          isolate: true,
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
      {
        // The container image named by IMAGE, against the same seeded
        // Actual (test/image/). Not part of `pnpm test`: it needs the
        // image built first.
        test: {
          name: "image",
          include: ["test/image/**/*.test.ts"],
          globalSetup: ["test/global-setup.ts"],
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
