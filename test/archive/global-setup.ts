// Global setup of the archive's project: the seeded Actual every end-to-end
// test has, but the server under test is the unpacked archive. Actual runs
// from its own npm package, as for the npm package's tests.

import { join } from "node:path";
import type { TestProject } from "vitest/node";
import { setupWith } from "../global-setup.js";
import { startActualFromNpm } from "../package/actual-from-npm.js";
import { unpack } from "./archive.js";

export default (project: TestProject) =>
  setupWith(project, {
    makeServer: () => {
      const { folder, remove } = unpack();
      return { entry: join(folder, "dist/index.js"), remove };
    },
    startActual: startActualFromNpm,
  });
