#!/usr/bin/env node
// The entry point: with no argument, the server; with `setup`, the questions
// that connect a budget to an AI app on this computer; with `token`, the
// command that administers tokens; with `enrollment`, the one that makes a
// sealing key and backs up the enrolled people; with `health`, the one that
// asks a running server whether it answers (all in cli/). It checks the
// Node version first: on an unsupported one it says why on stderr and
// exits, before anything loads Actual's library. Then it starts the server
// (main.ts), loaded only now, as a static import would load Actual's
// library first.

import { syncStderr } from "./log/stderr.js";
import { nodeVersionProblem } from "./node-version.js";

const problem = nodeVersionProblem(process.versions.node);
if (problem !== null) {
  // Synchronously: an exit right after an asynchronous write to a pipe
  // can cut the line (log/stderr.ts).
  syncStderr.write(problem);
  process.exit(1);
}

const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  const { main } = await import("./main.js");
  await main();
} else if (command === "setup") {
  const { setupMain } = await import("./cli/setup.js");
  process.exitCode = await setupMain(args);
} else if (command === "token") {
  const { tokenMain } = await import("./cli/index.js");
  process.exitCode = tokenMain(args);
} else if (command === "enrollment") {
  const { enrollmentMain } = await import("./cli/enrollment.js");
  process.exitCode = await enrollmentMain(args);
} else if (command === "health") {
  const { healthMain } = await import("./cli/health.js");
  process.exitCode = await healthMain();
} else {
  syncStderr.write(
    "Unknown command. Run it with no argument to serve, with `setup` to connect a budget to an AI app on this computer, with `token` to administer tokens, with `enrollment` to make a sealing key, an admin's link or a backup of the enrolled people, or with `health` to ask a running server whether it answers.\n",
  );
  process.exitCode = 1;
}
