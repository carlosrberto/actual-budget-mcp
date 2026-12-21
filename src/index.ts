// The server's entry point. It checks the Node version first: on an
// unsupported one it says why on stderr and exits, before anything
// loads Actual's library. Nothing else runs yet (phase 2 adds the MCP
// server over stdio).

import { nodeVersionProblem } from "./node-version.js";

const problem = nodeVersionProblem(process.versions.node);
if (problem !== null) {
  process.stderr.write(problem);
  process.exit(1);
}
