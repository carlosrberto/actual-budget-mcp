// Global setup of the package's project: the seeded Actual every
// end-to-end test has, but the server under test is the packed tarball,
// installed with npm, and Actual runs from its own npm package.

import { join } from "node:path";
import type { TestProject } from "vitest/node";
import { type ServerUnderTest, setupWith } from "../global-setup.js";
import { startActualFromNpm } from "./actual-from-npm.js";
import { makeNpmPlace } from "./npm.js";
import { tarball } from "./tarball.js";

function installPackage(): ServerUnderTest {
  const file = tarball();
  const place = makeNpmPlace("server");
  try {
    place.install(file);
  } catch (thrown) {
    place.remove();
    throw thrown;
  }
  return {
    // The link npm makes for the package's command.
    entry: join(place.dir, "node_modules/.bin/actual-budget-mcp"),
    remove: place.remove,
  };
}

export default (project: TestProject) =>
  setupWith(project, {
    makeServer: installPackage,
    startActual: startActualFromNpm,
  });
