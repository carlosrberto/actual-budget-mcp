// The MCP SDK's own diagnostics, into the server's log. Always passed
// to the SDK: its default is `console`, whose `debug` writes to stdout,
// the MCP channel over stdio.

import type { Log } from "../log/index.js";

export function sdkLogger(log: Log) {
  return {
    // Dropped: debug output is the SDK's own tracing.
    debug: () => undefined,
    warn: (first: unknown) =>
      log.write({
        level: "warn",
        event: "sdk",
        message: String(first).slice(0, 300),
      }),
  };
}
