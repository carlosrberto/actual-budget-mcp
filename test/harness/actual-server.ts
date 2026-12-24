// Starts a real Actual server in a container, and the few calls to its
// HTTP API that the harness needs: bootstrap, login, and making API
// keys. Read in @actual-app/sync-server 26.12.0 (the image's /app):
//
// - POST /account/bootstrap `{ password }` sets the server password once
//   (src/app-account.js, account-db.js `bootstrap`).
// - POST /account/login `{ loginMethod: "password", password }` answers
//   `{ status: "ok", data: { token } }`. Failed logins are rate limited:
//   5 per 15 minutes (`authRateLimiter`), so tests fail one at most.
// - POST /api-keys `{ name, fileIds }` with `X-ACTUAL-TOKEN` makes a key
//   `actual_<43 base64url chars>` scoped to those files (cloud file ids,
//   not sync ids), and answers it once; only its SHA-256 is stored
//   (src/app-api-keys.ts). A key is accepted wherever a session token
//   is, but `/sync/list-user-files` and every file request are limited
//   to the key's files (validate-budget-session.ts).
//
// In password mode the server has one user. Two people are two budgets
// of that user, each with an API key scoped to one budget: the server,
// not this code, keeps each key to its own budget. Real multi-user
// (OpenID) is not exercised here.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { testcontainers } from "./testcontainers.js";

/**
 * The image, pinned by tag and digest. Its version must match
 * @actual-app/api's (the global setup checks), because the library and
 * the server move together.
 */
export const ACTUAL_SERVER_VERSION = "26.12.0";
export const ACTUAL_SERVER_IMAGE = `actualbudget/actual-server:${ACTUAL_SERVER_VERSION}@sha256:8d54b6672b0f006b24280899baa16feb84f68b4e79b14040aaaed4227ebe3316`;

const PORT = 5006;

export interface RunningActual {
  readonly url: string;
  /** Undefined where it runs without a container (test/package/). */
  readonly containerId: string | undefined;
  stop(): Promise<void>;
}

export async function startActualServer(): Promise<RunningActual> {
  const { GenericContainer, Wait } = await testcontainers();
  const container = await new GenericContainer(ACTUAL_SERVER_IMAGE)
    .withExposedPorts(PORT)
    .withWaitStrategy(Wait.forHttp("/health", PORT).forStatusCode(200))
    .withStartupTimeout(120_000)
    .start();
  return {
    url: `http://${container.getHost()}:${container.getMappedPort(PORT)}`,
    containerId: container.getId(),
    async stop() {
      await container.stop();
    },
  };
}

/** Posts JSON and returns `data` of an `{ status: "ok" }` answer. */
async function post(
  url: string,
  body: unknown,
  token?: string,
): Promise<unknown> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (token !== undefined) headers["x-actual-token"] = token;
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const answer = (await response.json()) as {
    status?: string;
    reason?: string;
    data?: unknown;
  };
  if (answer.status !== "ok") {
    // The reason is the server's short code; the body sent (which may
    // hold a password) is never part of the error.
    throw new Error(
      `Actual server refused ${new URL(url).pathname}: ${String(answer.reason)} (${response.status})`,
    );
  }
  return answer.data;
}

export async function bootstrap(
  serverUrl: string,
  password: string,
): Promise<void> {
  await post(`${serverUrl}/account/bootstrap`, { password });
}

export async function login(
  serverUrl: string,
  password: string,
): Promise<string> {
  const data = (await post(`${serverUrl}/account/login`, {
    loginMethod: "password",
    password,
  })) as { token?: unknown };
  if (typeof data.token !== "string")
    throw new Error("Actual server login returned no token");
  return data.token;
}

export async function createApiKey(
  serverUrl: string,
  token: string,
  name: string,
  cloudFileIds: readonly string[],
): Promise<string> {
  const data = (await post(
    `${serverUrl}/api-keys`,
    { name, fileIds: cloudFileIds },
    token,
  )) as {
    key?: unknown;
  };
  if (typeof data.key !== "string")
    throw new Error("Actual server returned no API key");
  return data.key;
}

/** Gives a budget another name, as the server lists it; not in the budget. */
export async function renameBudget(
  serverUrl: string,
  token: string,
  fileId: string,
  name: string,
): Promise<void> {
  await post(`${serverUrl}/sync/update-user-filename`, { fileId, name }, token);
}

/** Revokes the keys of that name (`GET /api-keys`, `DELETE /api-keys/:id`). */
export async function revokeApiKey(
  serverUrl: string,
  token: string,
  name: string,
): Promise<void> {
  const headers = { "x-actual-token": token };
  const answer = await fetch(`${serverUrl}/api-keys`, { headers });
  const { data } = (await answer.json()) as {
    data: readonly { id: string; name: string }[];
  };
  const named = data.filter((key) => key.name === name);
  if (named.length === 0) throw new Error("No API key has that name");
  for (const { id } of named) {
    const url = `${serverUrl}/api-keys/${id}`;
    const { status } = await fetch(url, { method: "DELETE", headers });
    if (status !== 200) throw new Error(`Revoking a key answered ${status}`);
  }
}

/** What the server stores for one budget, to see whether anything wrote to it. */
export interface StoredBudget {
  /** Rows in the budget's sync message table. */
  readonly messages: number;
  /** SHA-256 of the budget's uploaded file. */
  readonly fileHash: string;
}

// Read inside the container with the server's own better-sqlite3:
// sync-server 26.12.0 keeps a budget's messages in
// /data/user-files/group-<sync id>.sqlite (`messages_binary`) and its
// uploaded file as /data/user-files/file-<cloud file id>.blob
// (src/app-sync.ts, getPathForGroupFile, getPathForUserFile).
const READ_STORED = `
const [syncId, fileId] = process.argv.slice(1);
const ok = /^[0-9a-f-]{36}$/;
if (!ok.test(syncId) || !ok.test(fileId)) throw new Error("bad id");
const Database = require("/app/node_modules/better-sqlite3");
const db = new Database("/data/user-files/group-" + syncId + ".sqlite", { readonly: true });
const { n } = db.prepare("SELECT count(*) AS n FROM messages_binary").get();
const hash = require("node:crypto").createHash("sha256")
  .update(require("node:fs").readFileSync("/data/user-files/file-" + fileId + ".blob"))
  .digest("hex");
process.stdout.write(JSON.stringify({ messages: n, fileHash: hash }));
`;

export async function readStoredBudget(
  containerId: string,
  syncId: string,
  cloudFileId: string,
): Promise<StoredBudget> {
  const { stdout } = await promisify(execFile)("docker", [
    "exec",
    containerId,
    "node",
    "-e",
    READ_STORED,
    syncId,
    cloudFileId,
  ]);
  return JSON.parse(stdout) as StoredBudget;
}
