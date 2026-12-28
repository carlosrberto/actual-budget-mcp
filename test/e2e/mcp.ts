// Runs the built server as a child process and connects the MCP SDK's
// own client to it over the child's stdio, as Claude Code would: the
// server gets its configuration from environment variables, and its
// stdout and stderr are both kept, raw, for the test to check.
//
// The transport is this file's, not the SDK's StdioClientTransport:
// that one's `ReadBuffer` (client 2.6.0, dist/src-*.mjs) skips a
// stdout line that isn't JSON (`if (error instanceof SyntaxError)
// continue;`), so a stray print from the server or a dependency would
// go unseen. Here every line the server writes is kept as it came, and
// `stdoutProblems` lists each one that isn't a JSON-RPC message. The
// framing is the SDK's: one JSON message per line, `\n`-terminated.

import { type ChildProcess, spawn } from "node:child_process";
import {
  Client,
  isJSONRPCErrorResponse,
  isJSONRPCNotification,
  isJSONRPCRequest,
  isJSONRPCResponse,
  type JSONRPCMessage,
  type Transport,
} from "@modelcontextprotocol/client";
import { ENV } from "../../src/config.js";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";
import type { SeededPerson } from "../global-setup.js";
import { context } from "./helpers.js";

export interface RunningServer {
  readonly client: Client;
  readonly child: ChildProcess;
  /** What the server wrote on stderr so far. */
  stderr(): string;
  /** Every line the server wrote on stdout so far, as written. */
  stdoutLines(): readonly string[];
  /** The stdout lines that aren't JSON-RPC messages, by index: none, ever. */
  stdoutProblems(): readonly string[];
  /** Resolves with the exit code (or null on a signal) once the child exits. */
  readonly exited: Promise<number | null>;
  close(): Promise<void>;
}

function isJsonRpc(value: unknown): boolean {
  const message = value as JSONRPCMessage;
  return (
    isJSONRPCRequest(message) ||
    isJSONRPCNotification(message) ||
    isJSONRPCResponse(message) ||
    isJSONRPCErrorResponse(message)
  );
}

/** A Transport over a child process's stdio that keeps its raw stdout. */
class RawStdioTransport implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;
  readonly lines: string[] = [];
  readonly problems: string[] = [];
  #pending = "";

  constructor(readonly child: ChildProcess) {}

  async start(): Promise<void> {
    this.child.stdout?.setEncoding("utf8");
    this.child.stdout?.on("data", (chunk: string) => {
      this.#pending += chunk;
      let end = this.#pending.indexOf("\n");
      while (end >= 0) {
        this.#line(this.#pending.slice(0, end));
        this.#pending = this.#pending.slice(end + 1);
        end = this.#pending.indexOf("\n");
      }
    });
    this.child.on("close", () => {
      if (this.#pending !== "") this.#line(this.#pending);
      this.#pending = "";
      this.onclose?.();
    });
  }

  #line(raw: string): void {
    this.lines.push(raw);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.problems.push(`line ${this.lines.length}: not JSON`);
      return;
    }
    if (!isJsonRpc(parsed)) {
      this.problems.push(`line ${this.lines.length}: not JSON-RPC`);
      return;
    }
    this.onmessage?.(parsed as JSONRPCMessage);
  }

  async send(message: JSONRPCMessage): Promise<void> {
    this.child.stdin?.write(`${JSON.stringify(message)}\n`);
  }

  async close(): Promise<void> {
    // As an MCP client stops a stdio server: end its stdin.
    this.child.stdin?.end();
  }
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

/**
 * How long a start may take to open the budget here. The server's own
 * default, 12 seconds, is for one person's machine; with other runs beside
 * this one, a good start takes longer, and one that Actual should refuse
 * says `timeout` before Actual has answered. A test of the limit itself
 * sets its own.
 */
const START_TIMEOUT_SECONDS = 60;
/** Longer than that, so the server's log says what went wrong, not the client. */
const CONNECT_TIMEOUT_MS = 120_000;

/** What a client runs instead of Node on the server's entry point, and where. */
export interface Run {
  readonly command: readonly [string, ...string[]];
  readonly cwd: string;
}

/** Starts the server with `env` (plus PATH and NODE_ENV) and connects. */
export async function startServer(
  env: Record<string, string>,
  options: {
    readonly modern?: boolean;
    readonly run?: Run;
  } = {},
): Promise<RunningServer> {
  const child = spawnServer(env, options.run);
  let stderr = "";
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => {
    stderr += chunk;
  });
  const exited = new Promise<number | null>((resolve) => {
    child.on("close", (code) => resolve(code));
  });
  const transport = new RawStdioTransport(child);
  const client = new Client(
    { name: "e2e", version: "0.0.0" },
    options.modern
      ? { versionNegotiation: { mode: { pin: "2026-07-28" } } }
      : {},
  );
  try {
    await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS });
  } catch (error) {
    // Say why: the server's log (which never holds a secret, as the
    // tests check) is the only account of a start that failed.
    child.kill("SIGKILL");
    throw new Error(
      `The server closed before connecting. Its log:\n${stderr}`,
      { cause: error },
    );
  }
  return {
    client,
    child,
    stderr: () => stderr,
    stdoutLines: () => transport.lines,
    stdoutProblems: () => transport.problems,
    exited,
    close: async () => {
      await client.close();
      await exited;
    },
  };
}

/**
 * Spawns the server with `env` (plus PATH, NODE_ENV and, over stdio, the
 * one that reads it, time to start), no client.
 */
export function spawnServer(
  env: Record<string, string>,
  run?: Run,
): ChildProcess {
  const patience =
    env[ENV.httpPort] === undefined
      ? { [ENV.startTimeout]: String(START_TIMEOUT_SECONDS) }
      : {};
  // As the image starts it (decision 0020). Without the page there is no
  // warning to silence, and one would fail the tests that read the log.
  const flags =
    env[ENROLL_ENV.database] === undefined
      ? []
      : ["--disable-warning=ExperimentalWarning"];
  const [program, ...args] = run?.command ?? [
    process.execPath,
    ...flags,
    context().serverEntry,
  ];
  return spawn(program, args, {
    // As a deployment runs Actual's library (test/README.md).
    env: {
      PATH: process.env.PATH ?? "",
      NODE_ENV: "production",
      ...patience,
      ...env,
    },
    stdio: ["pipe", "pipe", "pipe"],
    ...(run === undefined ? {} : { cwd: run.cwd }),
  });
}

/**
 * Runs the server with `env` and no client, as a client that started it
 * and is still waiting would; resolves when it exits by itself.
 */
export function runToExit(env: Record<string, string>) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawnServer(env);
      let stdout = "";
      let stderr = "";
      child.stdout?.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
    },
  );
}

/** Every JSON line of a log, parsed; a line that isn't JSON fails the test. */
export function logLines(stderr: string): Record<string, unknown>[] {
  return stderr
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line, index) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        // Its length, not its text: a stray line could hold anything.
        throw new Error(
          `log line ${index + 1} (${line.length} characters) is not JSON`,
        );
      }
    });
}

/** An id as the log has it: a UUID, the hash of one that isn't, or a budget's. */
const LOGGED_ID =
  /b-[0-9a-f]{12}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|sha256:[0-9a-f]{64}/g;

/** A time as the log has it: `toISOString`'s. */
const LOGGED_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

/**
 * A log's lines as one text to search for an amount or a name, without
 * what has digits of its own that could spell one by chance: the time, how
 * long a call took, and ids. Everything else a line has is there, and so are
 * a `time` that isn't one and a `durationMs` that isn't a number.
 */
export function loggedText(stderr: string): string {
  return logLines(stderr)
    .map((line) =>
      JSON.stringify(line, (key, value) =>
        (key === "time" && LOGGED_TIME.test(value)) ||
        (key === "durationMs" && typeof value === "number")
          ? undefined
          : value,
      ).replace(LOGGED_ID, "(id)"),
    )
    .join("\n");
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
