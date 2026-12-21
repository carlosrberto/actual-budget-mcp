// What a worker's environment keeps: everything but ACTUAL_ variables.
// Forking itself is proven end to end (test/e2e/workers-*.test.ts).

import { describe, expect, it } from "vitest";
import { workerEnv } from "./fork.js";

describe("workerEnv", () => {
  it("drops every ACTUAL_ variable and nothing else", () => {
    expect(
      workerEnv({
        PATH: "/bin",
        TMPDIR: "/tmp/x",
        NODE_EXTRA_CA_CERTS: "/ca.pem",
        ACTUAL_API_KEY: "secret",
        ACTUAL_PRINCIPALS_FILE: "/p.json",
        UNSET: undefined,
      }),
    ).toEqual({
      PATH: "/bin",
      TMPDIR: "/tmp/x",
      NODE_EXTRA_CA_CERTS: "/ca.pem",
    });
  });
});
