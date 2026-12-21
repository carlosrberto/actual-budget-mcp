// MCP over stdio: the SDK's `serveStdio`, given a factory for the MCP
// server. Nothing else may write to stdout.
//
// Read in @modelcontextprotocol/server 2.6.0 (dist/stdio.d.mts,
// dist/stdio.mjs): `serveStdio(factory, options)` reads the client's
// opening message, picks the protocol era from it (a 2025-era
// `initialize`, served as before, or a 2026-07-28 opening), and pins
// one server from the factory for the connection; it may also call the
// factory for a `server/discover` probe and discard that server, so a
// factory must be cheap and share its state. When stdin ends the
// transport closes; the process then exits once nothing else holds it.

import type { McpServer } from "@modelcontextprotocol/server";
import {
  type StdioServerHandle,
  serveStdio,
} from "@modelcontextprotocol/server/stdio";
import type { Log } from "../log/index.js";

export function serveOverStdio(
  factory: () => McpServer,
  log: Log,
): StdioServerHandle {
  return serveStdio(factory, {
    onerror: () =>
      log.write({
        level: "error",
        event: "transport",
        message: "The stdio transport reported an error.",
      }),
  });
}
