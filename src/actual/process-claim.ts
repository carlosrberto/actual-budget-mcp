// Actual's library keeps its state per process, so a process serves one
// connection for its whole life: a second person's credential would share
// that state. Whatever starts the library claims the process first.

import { ActualError } from "./errors.js";

let claimed = false;

/** Once per process, ever; then throws `process-claimed`. */
export function claimProcess(): void {
  if (claimed) throw new ActualError("process-claimed");
  claimed = true;
}
