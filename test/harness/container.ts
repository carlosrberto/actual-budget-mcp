// Actual's container, for the tests that look inside it or pause it. The
// package's tests run Actual without one (test/package/), so a test that
// needs it says so here, and not with a `docker` command on nothing.

import { inject } from "vitest";

export function actualContainer(): string {
  const { containerId } = inject("e2e");
  if (containerId === undefined) {
    throw new Error("Actual doesn't run in a container in this project");
  }
  return containerId;
}
