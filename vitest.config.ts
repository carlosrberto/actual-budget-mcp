import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: [
            "src/**/*.test.ts",
            "scripts/**/*.test.ts",
            "website/assets/**/*.test.ts",
          ],
          // Some run git or a child process, slow beside the e2e project.
          testTimeout: 60_000,
          hookTimeout: 60_000,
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
          // Generous: they only bound a test that hangs. A loaded machine
          // (another run beside this one) takes several times as long.
          testTimeout: 180_000,
          hookTimeout: 180_000,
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
      {
        // The npm package named by PACKAGE, a packed tarball, installed with
        // npm (test/package/). Not part of `pnpm test`: it has to be packed
        // first. No Docker: Actual runs from its own npm package.
        test: {
          name: "package",
          include: ["test/package/**/*.test.ts"],
          globalSetup: ["test/package/global-setup.ts"],
          // `npx` installs the package again, from the network.
          testTimeout: 180_000,
          hookTimeout: 180_000,
        },
      },
      {
        // The archive named by ARCHIVE, which Homebrew installs, unpacked
        // (test/archive/). As the npm package's: made first, and no Docker.
        test: {
          name: "archive",
          include: ["test/archive/**/*.test.ts"],
          globalSetup: ["test/archive/global-setup.ts"],
          testTimeout: 180_000,
          hookTimeout: 180_000,
        },
      },
    ],
  },
});
