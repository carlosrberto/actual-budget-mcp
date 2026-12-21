// Runs the built server as a child process and connects the MCP SDK's
// own client to it over stdio, as Claude Code would: the server gets
// its configuration from environment variables, and its stderr is kept
// so a test can read the log.
//
// Read in @modelcontextprotocol/client 2.6.0 (dist/stdio.mjs):
// `StdioClientTransport` spawns `command` with `args`, an environment
// made of a few inherited variables (HOME, PATH, ...) plus `env`, and
// `stderr: "pipe"` exposes the child's stderr as a stream. Each line on
// the child's stdout is parsed as a JSON-RPC message; a line that
// isn't one reaches the transport's `onerror`, which is how a test
// sees anything but MCP on stdout.

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { ENV } from "../../src/config.js";
import type { SeededPerson } from "../global-setup.js";
import { context } from "./helpers.js";

export interface RunningServer {
  readonly client: Client;
  /** What the server wrote on stderr so far. */
  stderr(): string;
  /** Anything the client could not read as MCP on the server's stdout. */
  readonly transportErrors: Error[];
  close(): Promise<void>;
}

/** The server's environment for a person: their key, budget and password. */
export function envFor(
  person: SeededPerson,
  change: Record<string, string> = {},
): Record<string, string> {
  return {
    [ENV.serverUrl]: context().serverUrl,
    [ENV.apiKey]: person.apiKey,
    [ENV.syncId]: person.syncId,
    ...(person.encryptionPassword === undefined
      ? {}
      : { [ENV.encryptionPassword]: person.encryptionPassword }),
    ...change,
  };
}

export async function startServer(
  env: Record<string, string>,
  options: { readonly modern?: boolean } = {},
): Promise<RunningServer> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [context().serverEntry],
    // As a deployment runs Actual's library (test/README.md).
    env: { NODE_ENV: "production", ...env },
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  const transportErrors: Error[] = [];
  const client = new Client(
    { name: "e2e", version: "0.0.0" },
    options.modern
      ? { versionNegotiation: { mode: { pin: "2026-07-28" } } }
      : {},
  );
  client.onerror = (error) => {
    transportErrors.push(error);
  };
  await client.connect(transport);
  return {
    client,
    stderr: () => stderr,
    transportErrors,
    close: () => client.close(),
  };
}

/** Every JSON line of a log, parsed; a line that isn't JSON fails the test. */
export function logLines(stderr: string): Record<string, unknown>[] {
  return stderr
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** Whether any secret appears in a text, by index; never the secret itself. */
export function leakedSecrets(
  text: string,
  secrets: readonly string[],
): number[] {
  return secrets
    .map((secret, index) => (text.includes(secret) ? index : -1))
    .filter((index) => index >= 0);
}
