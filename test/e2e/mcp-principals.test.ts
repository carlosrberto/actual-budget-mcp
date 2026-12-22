// The built server over stdio, configured with a principals file: it
// serves the person ACTUAL_PRINCIPAL names, with the secrets its worker
// reads from that person's files; it refuses, before starting any
// worker, a principal that matches no one, a file with two entries for
// one id, a secret written into the file, and the file with the
// one-person variables also set. No secret reaches its log.

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import { context } from "./helpers.js";
import {
  envFor,
  leakedSecrets,
  logLines,
  runToExit,
  startServer,
} from "./mcp.js";

const { userA, userB, serverUrl } = context();
const SECRETS = [userA.apiKey, userB.apiKey, userB.encryptionPassword ?? ""];

let dir: string;

const entry = (id: string, person: typeof userA, password = false) => ({
  id,
  serverUrl,
  syncId: person.syncId,
  apiKeyFile: `${id}-key`,
  ...(password ? { encryptionPasswordFile: `${id}-password` } : {}),
});

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "e2e-principals-"));
  const write = (name: string, text: string) =>
    writeFile(join(dir, name), text, { mode: 0o600 });
  await write("user-a-key", `${userA.apiKey}\n`);
  await write("user-b-key", userB.apiKey);
  await write("user-b-password", `${userB.encryptionPassword ?? ""}\n`);
  await write(
    "principals.json",
    JSON.stringify({
      principals: [entry("user-a", userA), entry("user-b", userB, true)],
    }),
  );
});

/** A principals file in the test's folder, from its entries. */
async function principalsFile(name: string, principals: unknown[]) {
  const path = join(dir, name);
  await writeFile(path, JSON.stringify({ principals }));
  return path;
}

function fileEnv(principal: string, path = join(dir, "principals.json")) {
  return { [ENV.principalsFile]: path, [ENV.principal]: principal };
}

interface Answer {
  accounts: { id: string }[];
}

describe("a principals file", () => {
  it.each([
    ["user-a", userA, ["wallet"]],
    ["user-b", userB, []],
  ] as const)(
    "serves %s their own budget, and only theirs",
    async (id, person, closed) => {
      const server = await startServer(fileEnv(id));
      try {
        const result = await server.client.callTool({
          name: "list_accounts",
          arguments: {},
        });
        expect(result.isError).toBeFalsy();
        const ids = (result.structuredContent as unknown as Answer).accounts
          .map((account) => account.id)
          .sort();
        expect(ids).toEqual(
          Object.entries(person.accountIds)
            .filter(([key]) => !closed.includes(key as never))
            .map(([, accountId]) => accountId)
            .sort(),
        );
        const lines = logLines(server.stderr());
        // The log names the principal on its tool lines.
        expect(lines).toContainEqual(
          expect.objectContaining({
            event: "tool",
            principal: id,
            outcome: "ok",
          }),
        );
        expect(leakedSecrets(server.stderr(), SECRETS)).toEqual([]);
        expect(server.stdoutProblems()).toEqual([]);
      } finally {
        await server.close();
      }
    },
  );
});

/** Runs a server that must refuse at start; returns its log lines. */
async function refusedStart(env: Record<string, string>) {
  const { code, stdout, stderr } = await runToExit(env);
  expect(code).toBe(1);
  expect(stdout).toBe("");
  expect(leakedSecrets(stderr, SECRETS)).toEqual([]);
  const lines = logLines(stderr);
  // Refused before any worker: no worker line at all.
  expect(lines.filter((line) => line.event === "worker")).toEqual([]);
  return lines;
}

describe("refused before any worker starts", () => {
  it("a principal the file doesn't have", async () => {
    expect(await refusedStart(fileEnv("user-c"))).toEqual([
      expect.objectContaining({
        event: "start",
        outcome: "failed",
        message: `${ENV.principal} names no principal in ${ENV.principalsFile}.`,
      }),
    ]);
  });

  it("two entries with one id", async () => {
    const path = await principalsFile("twins.json", [
      entry("user-a", userA),
      { ...entry("user-a", userB), apiKeyFile: "user-b-key" },
    ]);
    const [line] = await refusedStart(fileEnv("user-a", path));
    expect(line?.message).toMatch(/Two principals have the id "user-a"/);
  });

  it("a key written into the file, without printing it", async () => {
    const path = await principalsFile("inline.json", [
      { ...entry("user-a", userA), apiKey: userA.apiKey },
    ]);
    const [line] = await refusedStart(fileEnv("user-a", path));
    expect(line?.message).toMatch(/"apiKey".*Secrets are never in this file/);
  });

  it("an empty file", async () => {
    const path = await principalsFile("empty.json", []);
    const [line] = await refusedStart(fileEnv("user-a", path));
    expect(line?.message).toMatch(/principals list is empty/);
  });

  it("the file and the one-person variables together", async () => {
    const [line] = await refusedStart({
      ...envFor(userA),
      ...fileEnv("user-a"),
    });
    expect(line?.message).toMatch(/are both set/);
  });
});

describe("a secret file the worker can't use", () => {
  it("fails the check at start, naming the entry's field", async () => {
    await writeFile(join(dir, "empty-key"), "\n");
    const path = await principalsFile("no-key.json", [
      { ...entry("user-a", userA), apiKeyFile: "empty-key" },
    ]);
    const { code, stderr } = await runToExit(fileEnv("user-a", path));
    expect(code).toBe(1);
    const failed = logLines(stderr).filter((line) => line.event === "start");
    expect(failed).toEqual([
      expect.objectContaining({
        outcome: "failed",
        code: "credential-unreadable",
        principal: "user-a",
        message: expect.stringContaining("apiKeyFile"),
      }),
    ]);
  });

  it("a key for another person's budget is refused by Actual itself", async () => {
    const path = await principalsFile("crossed.json", [
      { ...entry("user-a", userA), apiKeyFile: "user-b-key" },
    ]);
    const { code, stderr } = await runToExit(fileEnv("user-a", path));
    expect(code).toBe(1);
    expect(logLines(stderr)).toContainEqual(
      expect.objectContaining({ event: "start", code: "budget-not-found" }),
    );
    expect(leakedSecrets(stderr, SECRETS)).toEqual([]);
  });
});
