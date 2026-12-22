// Reading a budget never uploads it (decision 0004), not even one whose
// file says it was last uploaded long ago. Actual's library uploads a
// budget it loads when the budget's `lastUploaded` pref is 7 days old
// or more (`possiblyUpload`, called by `loadBudget`, @actual-app/api
// 26.12.0 dist/index.js), and doesn't await the upload. A download
// writes `lastUploaded` as today (`downloadBudget`), whatever the
// file's metadata.json says, so a fresh copy never qualifies: this
// test shows it against the real server, with the date the seed put in
// User A's file (test/seed/apply.ts, `uploadedLongAgo`).

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { afterAll, beforeAll, expect, it } from "vitest";
import { sweepStaleCopies } from "../../src/actual/copies.js";
import { dayOf } from "../../src/actual/days.js";
import { forkWorker } from "../../src/principals/fork.js";
import { createWorkerSource } from "../../src/principals/worker-source.js";
import { budgetAccess, TOOLS } from "../../src/tools/index.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { LONG_AGO } from "../seed/apply.js";
import { context } from "./helpers.js";

const { userA, serverUrl } = context();
const WORKER_ENTRY = join(dirname(context().serverEntry), "worker.js");

let proxy: HoldProxy;

beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
});

afterAll(async () => {
  await proxy.close();
});

/** One stored or deflated entry of a zip, by name (local file headers). */
function zipEntry(zip: Buffer, name: string): Buffer {
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50; ) {
    const method = zip.readUInt16LE(at + 8);
    const size = zip.readUInt32LE(at + 18);
    const nameLength = zip.readUInt16LE(at + 26);
    const extraLength = zip.readUInt16LE(at + 28);
    const start = at + 30 + nameLength + extraLength;
    const entryName = zip.toString("utf8", at + 30, at + 30 + nameLength);
    const data = zip.subarray(start, start + size);
    if (entryName === name) return method === 8 ? inflateRawSync(data) : data;
    at = start + size;
  }
  throw new Error(`no ${name} in the file`);
}

it("is what the server's file says: last uploaded long ago", async () => {
  const answer = await fetch(`${serverUrl}/sync/download-user-file`, {
    headers: {
      "x-actual-token": userA.apiKey,
      "x-actual-file-id": userA.cloudFileId,
    },
  });
  expect(answer.status).toBe(200);
  const meta = JSON.parse(
    zipEntry(Buffer.from(await answer.arrayBuffer()), "metadata.json").toString(
      "utf8",
    ),
  );
  expect(meta.lastUploaded).toBe(LONG_AGO);
});

it("gets no upload, nor any other change, when read", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "e2e-no-upload-"));
  const source = createWorkerSource({
    spawn: () =>
      forkWorker(WORKER_ENTRY, {
        PATH: process.env.PATH,
        NODE_ENV: "production",
      }),
    spec: () => ({
      serverUrl: proxy.url,
      syncId: userA.syncId,
      apiKey: { value: userA.apiKey },
      tempRoot,
    }),
    requestTimeoutMs: 120_000,
    sweep: () => sweepStaleCopies(tempRoot),
    log: { write: () => undefined },
  });
  const listAccounts = TOOLS.find((tool) => tool.name === "list_accounts");
  if (listAccounts === undefined) throw new Error("no list_accounts");
  try {
    for (let i = 0; i < 2; i += 1) {
      await listAccounts.run(listAccounts.input.parse({}), {
        budget: budgetAccess(source),
        today: () => dayOf(new Date()),
      });
    }
    // No wait for a late upload: each worker is gone with its read,
    // and the library with it.
  } finally {
    await source.stop();
  }
  const seen = [...proxy.requests];
  // The reads did reach the server.
  expect(
    seen.filter((r) => r.endsWith("/sync/download-user-file")),
  ).toHaveLength(2);
  // And changed nothing there: no upload, no rename, no reset, no delete.
  expect(
    seen.filter((r) =>
      /upload-user-file|update-user-filename|reset-user-file|delete-user-file|upload-file-web/.test(
        r,
      ),
    ),
  ).toEqual([]);
});
