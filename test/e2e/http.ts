// Runs the built server over HTTP for user A and user B, as a deployment
// would: a principals file, tokens made with the server's own `token`
// command, and the MCP SDK's client with a header token, as Claude Code
// connects. Actual is reached through a proxy (harness/hold-proxy.ts),
// so a test can hold a read, or see that nothing was asked.

import { type ChildProcess, execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { get } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { TOKENS_ENV } from "../../src/auth/tokens-mode.js";
import { ENV } from "../../src/config.js";
import { context } from "./helpers.js";
import { spawnServer } from "./mcp.js";

export interface Deployment {
  readonly dir: string;
  /** The server's environment, HTTP's port included. */
  readonly env: Record<string, string>;
  readonly tokensPath: string;
  /** Runs `token <args>`; rejects when it fails. */
  token(...args: string[]): Promise<{ stdout: string; stderr: string }>;
  /** Makes a token for a person and returns it. */
  tokenFor(person: string): Promise<string>;
}

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (address === null || typeof address === "string") throw new Error("port");
  return address.port;
}

/** A principals file with these entries, files beside it, and no tokens yet. */
export async function deploymentOf(
  principals: readonly unknown[],
  files: Readonly<Record<string, string>>,
): Promise<Deployment> {
  const { serverEntry } = context();
  const dir = await mkdtemp(join(tmpdir(), "e2e-http-"));
  const contents = {
    ...files,
    "principals.json": JSON.stringify({ principals }),
  };
  for (const [name, text] of Object.entries(contents)) {
    await writeFile(join(dir, name), text, { mode: 0o600 });
  }
  const tokensPath = join(dir, "tokens.json");
  const env = {
    [ENV.principalsFile]: join(dir, "principals.json"),
    [TOKENS_ENV.tokensFile]: tokensPath,
    [ENV.httpPort]: String(await freePort()),
  };
  const token = (...args: string[]) =>
    promisify(execFile)(process.execPath, [serverEntry, "token", ...args], {
      env: { PATH: process.env.PATH ?? "", ...env },
    });
  return {
    dir,
    env,
    tokensPath,
    token,
    tokenFor: async (person) => (await token("create", person)).stdout.trim(),
  };
}

/**
 * A principals file for user A and user B, their secrets, and no tokens
 * yet; with who each is at an OIDC provider, when given, and writes on
 * for whoever is in `writers`.
 */
export function deployment(
  actualUrl: string,
  identities: Readonly<Record<string, string>> = {},
  writers: readonly string[] = [],
): Promise<Deployment> {
  const { userA, userB } = context();
  const entry = (id: string, syncId: string) => ({
    id,
    serverUrl: actualUrl,
    syncId,
    apiKeyFile: `${id}-key`,
    ...(identities[id] === undefined ? {} : { oidcIdentity: identities[id] }),
    ...(writers.includes(id) ? { writes: true } : {}),
  });
  return deploymentOf(
    [
      entry("user-a", userA.syncId),
      {
        ...entry("user-b", userB.syncId),
        encryptionPasswordFile: "user-b-password",
      },
    ],
    {
      "user-a-key": userA.apiKey,
      "user-b-key": userB.apiKey,
      "user-b-password": userB.encryptionPassword ?? "",
    },
  );
}

export interface HttpServer {
  readonly url: string;
  readonly child: ChildProcess;
  stdout(): string;
  stderr(): string;
  readonly exited: Promise<number | null>;
  stop(): Promise<number | null>;
}

/** Starts the server; resolves once it says it is serving. */
export async function startHttp(
  env: Record<string, string>,
): Promise<HttpServer> {
  const child = spawnServer(env);
  // A test that fails before its own stop leaves no server listening.
  process.once("exit", () => child.kill("SIGKILL"));
  let stdout = "";
  let stderr = "";
  const exited = new Promise<number | null>((resolve) => {
    child.on("close", (code) => resolve(code));
  });
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  await new Promise<void>((resolve, reject) => {
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
      if (/"event":"start","outcome":"ok"/.test(stderr)) resolve();
    });
    exited.then(() =>
      reject(new Error(`The server exited at start. Its log:\n${stderr}`)),
    );
  });
  return {
    url: `http://127.0.0.1:${env[ENV.httpPort]}/mcp`,
    child,
    stdout: () => stdout,
    stderr: () => stderr,
    exited,
    stop: () => {
      child.kill("SIGTERM");
      return exited;
    },
  };
}

/** The SDK's client with a fixed header token, of either protocol era. */
export async function connect(
  url: string,
  token: string,
  options: { readonly modern?: boolean } = {},
): Promise<Client> {
  const client = new Client(
    { name: "e2e", version: "0.0.0" },
    options.modern
      ? { versionNegotiation: { mode: { pin: "2026-07-28" } } }
      : {},
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

/** One GET, for a name that isn't where the server is. */
export function getAs(
  origin: string,
  host: string,
  path: string,
): Promise<{ status: number | undefined; body: string }> {
  return new Promise((resolve, reject) => {
    get(`${origin}${path}`, { headers: { host } }, (answer) => {
      let body = "";
      answer.setEncoding("utf8");
      answer.on("data", (chunk: string) => {
        body += chunk;
      });
      answer.on("end", () => resolve({ status: answer.statusCode, body }));
    }).on("error", reject);
  });
}

/** An answer read whole. */
export interface RawAnswer {
  readonly status: number;
  readonly headers: Headers;
  readonly body: string;
}

/** Every answer `rawCall` got, as text, to check that none holds a token. */
export const answered: string[] = [];

/** A bare `tools/call` of list_accounts, with exactly these headers. */
export async function rawCall(
  url: string,
  headers: Record<string, string>,
  body?: string,
): Promise<RawAnswer> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers,
    },
    body:
      body ??
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_accounts", arguments: {} },
      }),
  });
  const answer = {
    status: response.status,
    headers: response.headers,
    body: await response.text(),
  };
  answered.push(JSON.stringify([...answer.headers]), answer.body);
  return answer;
}
