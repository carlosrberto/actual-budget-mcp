// The server's entry point. It checks the Node version first: on an
// unsupported one it says why on stderr and exits, before anything
// loads Actual's library. Then it starts the server (main.ts), loaded
// only now, as a static import would load Actual's library first.

import { nodeVersionProblem } from "./node-version.js";

const problem = nodeVersionProblem(process.versions.node);
if (problem !== null) {
  process.stderr.write(problem);
  process.exit(1);
}

const { main } = await import("./main.js");
await main();
