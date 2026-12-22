// The built server over real HTTP, for user A and user B at once: each token
// reaches its own person's budget and no other; one person's reads take
// turns while the other's go on; and every refusal comes before a
// worker starts or Actual is asked.

import { execFileSync, spawn } from "node:child_process";
import { closeSync, constants, openSync, readSync } from "node:fs";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Client } from "@modelcontextprotocol/client";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { COPY_PREFIX } from "../../src/actual/copies.js";
import { ENV } from "../../src/config.js";
import { DEFAULT_MAX_WAITING } from "../../src/principals/worker-source.js";
import { MAX_BODY_BYTES } from "../../src/transport/http.js";
import {
  DOWNLOAD_PATH,
  type HoldProxy,
  startHoldProxy,
} from "../harness/hold-proxy.js";
import { context, heldDuring, tempRoot } from "./helpers.js";
import {
  answered,
  connect,
  type Deployment,
  deployment,
  type HttpServer,
  rawCall,
  startHttp,
} from "./http.js";
import { leakedSecrets, logLines, runToExit } from "./mcp.js";

const { userA, userB, serverUrl } = context();

let proxy: HoldProxy;
let place: Deployment;
let server: HttpServer;
let tokenA: string;
let tokenB: string;

beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  place = await deployment(proxy.url);
  tokenA = await place.tokenFor("user-a");
  tokenB = await place.tokenFor("user-b");
  server = await startHttp(place.env);
});

afterAll(async () => {
  await server?.stop();
  await proxy?.close();
});

// The last of a full line waits for twenty reads: more than the client's
// own limit (60 s) on a loaded machine.
const list = (client: Client) =>
  client.callTool(
    { name: "list_accounts", arguments: {} },
    { timeout: 170_000 },
  );

function idsOf(result: Awaited<ReturnType<typeof list>>): string[] {
  expect(result.isError).toBeFalsy();
  const { accounts } = result.structuredContent as unknown as {
    accounts: { id: string }[];
  };
  return accounts.map((account) => account.id).sort();
}

/** Every open account of a person's budget; user A's wallet is closed. */
const openIds = (person: typeof userA) =>
  Object.entries(person.accountIds)
    .filter(([key]) => key !== "wallet")
    .map(([, id]) => id)
    .sort();

const workerStarts = () =>
  logLines(server.stderr()).filter(
    (line) => line.event === "worker" && line.message === "Started a worker.",
  ).length;

describe("each person's own budget", () => {
  it.each([
    ["user-a", false],
    ["user-b", false],
    ["user-a", true],
    ["user-b", true],
  ])("%s, over the 2026-07-28 protocol: %s", async (who, modern) => {
    const [token, person] =
      who === "user-a" ? [tokenA, userA] : [tokenB, userB];
    const client = await connect(server.url, token, { modern });
    try {
      expect(idsOf(await list(client))).toEqual(openIds(person));
      expect(logLines(server.stderr()).at(-1)).toMatchObject({
        event: "tool",
        principal: who,
        outcome: "ok",
      });
    } finally {
      await client.close();
    }
  });
});

describe("at the same time", () => {
  it("one person's held read doesn't hold the other's", async () => {
    const [a, b] = [
      await connect(server.url, tokenA),
      await connect(server.url, tokenB),
    ];
    const { held } = proxy.holdNext(DOWNLOAD_PATH);
    let done = false;
    const waiting = list(a).finally(() => {
      done = true;
    });
    await heldDuring(held, waiting);
    expect(idsOf(await list(b))).toEqual(openIds(userB));
    expect(done).toBe(false);
    proxy.release();
    expect(idsOf(await waiting)).toEqual(openIds(userA));
    await Promise.all([a.close(), b.close()]);
  });

  it("one person's burst takes turns in one line, and past it is busy", async () => {
    // Two clients with one token: the line is the person's, not a client's.
    const clients = [
      await connect(server.url, tokenA),
      await connect(server.url, tokenA),
    ] as const;
    const before = workerStarts();
    const { held } = proxy.holdNext(DOWNLOAD_PATH);
    const first = list(clients[0]);
    await heldDuring(held, first);
    const burst = Array.from({ length: DEFAULT_MAX_WAITING + 2 }, (_, i) =>
      list(clients[i % 2 === 0 ? 0 : 1]),
    );
    // The two past the line are answered while the first is still held.
    const refused: unknown[] = [];
    await new Promise<void>((resolve) => {
      for (const call of burst) {
        call.then((result) => {
          if (result.isError) refused.push(result.content);
          if (refused.length === 2) resolve();
        });
      }
    });
    expect(JSON.stringify(refused)).toMatch(/busy: .*busy: /);
    expect(workerStarts()).toBe(before + 1);
    proxy.release();
    expect(idsOf(await first)).toEqual(openIds(userA));
    const answers = (await Promise.all(burst)).filter((r) => !r.isError);
    expect(answers).toHaveLength(DEFAULT_MAX_WAITING);
    for (const answer of answers) expect(idsOf(answer)).toEqual(openIds(userA));
    await Promise.all(clients.map((client) => client.close()));
  });
});

/** Runs `ask`, which must reach neither a worker nor Actual. */
async function untouched(ask: () => Promise<void>): Promise<void> {
  logMark = logLines(server.stderr()).length;
  const [workers, requests] = [workerStarts(), proxy.requests.length];
  await ask();
  expect(workerStarts()).toBe(workers);
  expect(proxy.requests.length).toBe(requests);
}

let logMark = 0;

/**
 * The code of the newest line logged since `untouched` began. The log never
 * makes a request wait for it (src/log/deferred.ts), so a line can come
 * after the answer.
 */
async function lastCode(): Promise<unknown> {
  let code: unknown;
  await vi.waitFor(
    () => {
      const fresh = logLines(server.stderr())
        .slice(logMark)
        .filter((line) => line.code !== undefined);
      expect(
        fresh.length,
        "a coded log line since the request",
      ).toBeGreaterThan(0);
      code = fresh.at(-1)?.code;
    },
    { timeout: 10_000, interval: 20 },
  );
  return code;
}

describe("refused before any worker or Actual", () => {
  it("no token: a 401 whose challenge has no error", () =>
    untouched(async () => {
      const answer = await rawCall(server.url, {});
      expect(answer.status).toBe(401);
      expect(answer.headers.get("www-authenticate")).toBe(
        'Bearer realm="actual-budget-mcp"',
      );
      expect(await lastCode()).toBe("no-token");
    }));

  it.each([
    ["one no one has", `abm_${"A".repeat(43)}`, "unknown-token"],
    ["one that isn't ours", "actual_nonsense", "malformed-token"],
  ])("a token: %s", (_what, token, code) =>
    untouched(async () => {
      const answer = await rawCall(server.url, {
        Authorization: `Bearer ${token}`,
      });
      expect(answer.status).toBe(401);
      expect(answer.headers.get("www-authenticate")).toMatch(
        /^Bearer .*error="invalid_token"/,
      );
      expect(await lastCode()).toBe(code);
    }),
  );

  it("a person's Actual key, which is not a token here", () =>
    untouched(async () => {
      const answer = await rawCall(server.url, {
        Authorization: `Bearer ${userA.apiKey}`,
      });
      expect(answer.status).toBe(401);
    }));

  it("two Authorization headers, though each is good", () =>
    untouched(async () => {
      const status = await new Promise((resolve, reject) => {
        const outgoing = request(
          server.url,
          {
            method: "POST",
            headers: {
              Authorization: [`Bearer ${tokenA}`, `Bearer ${tokenB}`],
            },
          },
          (incoming) => resolve(incoming.resume().statusCode),
        );
        outgoing.on("error", reject);
        outgoing.end("{}");
      });
      expect(status).toBe(401);
      expect(await lastCode()).toBe("malformed-token");
    }));

  it("a good token from a page on another site", () =>
    untouched(async () => {
      const answer = await rawCall(server.url, {
        Authorization: `Bearer ${tokenA}`,
        Origin: "https://evil.example",
      });
      expect(answer.status).toBe(403);
    }));

  it("a body over the limit, with a good token", () =>
    untouched(async () => {
      const answer = await rawCall(
        server.url,
        { Authorization: `Bearer ${tokenA}` },
        "x".repeat(MAX_BODY_BYTES + 1),
      );
      expect(answer.status).toBe(413);
    }));

  it("a token revoked while the server runs", async () => {
    const token = await place.tokenFor("user-a");
    const ask = () => rawCall(server.url, { Authorization: `Bearer ${token}` });
    const before = await ask();
    expect(before.status).toBe(200);
    const { stdout } = await place.token("list");
    const id = stdout.trim().split("\n").at(-1)?.split("\t")[0] ?? "";
    await place.token("revoke", id);
    await untouched(async () => {
      expect((await ask()).status).toBe(401);
    });
    // The others still work.
    const others = await rawCall(server.url, {
      Authorization: `Bearer ${tokenA}`,
    });
    expect(others.status).toBe(200);
  });

  it("everyone, with a 503, while the tokens file can't be used", async () => {
    const good = await readFile(place.tokensPath, "utf8");
    const ask = () =>
      rawCall(server.url, { Authorization: `Bearer ${tokenA}` });
    await untouched(async () => {
      await writeFile(place.tokensPath, "{");
      expect((await ask()).status).toBe(503);
      expect(await lastCode()).toBe("tokens-file-unusable");
      await rename(place.tokensPath, `${place.tokensPath}.away`);
      expect((await ask()).status).toBe(503);
    });
    await writeFile(place.tokensPath, good);
    const again = await ask();
    expect(again.status).toBe(200);
  });

  it("a token for someone the running server doesn't have", async () => {
    const good = await readFile(place.tokensPath, "utf8");
    await writeFile(place.tokensPath, good.replaceAll('"user-a"', '"user-c"'));
    await untouched(async () => {
      const answer = await rawCall(server.url, {
        Authorization: `Bearer ${tokenA}`,
      });
      expect(answer.status).toBe(403);
      expect(await lastCode()).toBe("unknown-principal");
    });
    await writeFile(place.tokensPath, good);
  });
});

describe("no token and no secret", () => {
  it("is in the log, the tokens file or any answer; stdout is empty", async () => {
    const secrets = [
      tokenA,
      tokenB,
      userA.apiKey,
      userB.apiKey,
      userB.encryptionPassword ?? "",
    ];
    expect(leakedSecrets(server.stderr(), secrets)).toEqual([]);
    expect(
      leakedSecrets(await readFile(place.tokensPath, "utf8"), secrets),
    ).toEqual([]);
    // Every refusal above and every answer read whole, headers included.
    expect(answered.length).toBeGreaterThan(20);
    expect(leakedSecrets(answered.join("\n"), secrets)).toEqual([]);
    expect(server.stdout()).toBe("");
  });
});

describe("a start that would serve no one, or someone unknown", () => {
  const line = (text: string) => ({ text });
  it.each([
    ["no tokens file", undefined, /could not be read/],
    ["no tokens", line('{"tokens":[]}'), /has no tokens/],
    ["a malformed file", line("abm_"), /not valid JSON/],
  ])("is refused: %s", async (_what, file, why) => {
    const other = await deployment(serverUrl);
    if (file !== undefined) await writeFile(other.tokensPath, file.text);
    const { code, stdout, stderr } = await runToExit(other.env);
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(logLines(stderr)).toEqual([
      expect.objectContaining({
        event: "start",
        outcome: "failed",
        message: expect.stringMatching(why),
      }),
    ]);
  });

  it("is refused: a token for a person who left the principals file", async () => {
    const other = await deployment(serverUrl);
    await other.tokenFor("user-b");
    const path = other.env[ENV.principalsFile] ?? "";
    const parsed = JSON.parse(await readFile(path, "utf8")) as {
      principals: unknown[];
    };
    await writeFile(
      path,
      JSON.stringify({ principals: parsed.principals.slice(0, 1) }),
    );
    const { code, stderr } = await runToExit(other.env);
    expect(code).toBe(1);
    expect(stderr).toMatch(/is for \\"user-b\\", who isn't in/);
  });
});

describe("stopped in the middle of a read", () => {
  it("takes no new connection, ends the worker, removes its copy and exits", async () => {
    const dir = await tempRoot();
    const other = await deployment(proxy.url);
    const token = await other.tokenFor("user-a");
    const stopping = await startHttp({ ...other.env, TMPDIR: dir });
    // Runs after a timeout too, when a `finally` never comes.
    onTestFinished(() => void stopping.child.kill("SIGKILL"));
    const copies = async () =>
      (await readdir(dir)).filter((name) => name.startsWith(COPY_PREFIX));
    let worker: number | undefined;
    try {
      const { held } = proxy.holdNext(DOWNLOAD_PATH);
      const call = rawCall(stopping.url, { Authorization: `Bearer ${token}` });
      call.catch(() => undefined);
      await heldDuring(held, call);
      expect(await copies()).toHaveLength(1);
      // A stuck worker makes the stop take its two seconds of grace, so
      // there is a server still running to be refused by.
      worker = Number(
        execFileSync("pgrep", ["-P", String(stopping.child.pid)], {
          encoding: "utf8",
        }),
      );
      process.kill(worker, "SIGSTOP");
      stopping.child.kill("SIGTERM");
      await sleep(500);
      expect(stopping.child.exitCode).toBeNull();
      await expect(rawCall(stopping.url, {})).rejects.toMatchObject({
        cause: { code: "ECONNREFUSED" },
      });
      expect(await stopping.exited).toBe(0);
      expect(await copies()).toEqual([]);
    } finally {
      stopping.child.kill("SIGKILL");
      await stopping.exited;
      if (worker !== undefined) {
        try {
          process.kill(worker, "SIGKILL");
        } catch {
          // Gone, as it should be.
        }
      }
      proxy.release();
    }
  });
});

/** What a FIFO holds now, without waiting for more. */
function readAvailable(path: string): string {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  const chunk = Buffer.alloc(64 * 1024);
  const read: Buffer[] = [];
  try {
    for (;;) {
      const count = readSync(fd, chunk);
      if (count === 0) break;
      read.push(Buffer.from(chunk.subarray(0, count)));
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error;
  } finally {
    closeSync(fd);
  }
  return Buffer.concat(read).toString("utf8");
}

describe("a log nobody reads", () => {
  it("doesn't stop the server, and is written out if read as it exits", async () => {
    const other = await deployment(serverUrl);
    const token = await other.tokenFor("user-b");
    // A pipe held open, both ways, and never read: it fills after a few
    // hundred lines, and holds 64 KiB on Linux and on macOS.
    const fifo = join(other.dir, "log");
    execFileSync("mkfifo", [fifo]);
    const log = openSync(fifo, "r+");
    const child = spawn(process.execPath, [context().serverEntry], {
      env: { PATH: process.env.PATH ?? "", ...other.env },
      stdio: ["ignore", "ignore", log],
    });
    onTestFinished(() => void child.kill("SIGKILL"));
    const exited = new Promise((resolve) => child.on("exit", resolve));
    const url = `http://127.0.0.1:${other.env[ENV.httpPort]}/mcp`;
    try {
      const up = async () => {
        while ((await rawCall(url, {}).catch(() => null)) === null) {
          await sleep(50);
        }
      };
      await up();
      const began = performance.now();
      for (let batch = 0; batch < 30; batch += 1) {
        const answers = await Promise.all(
          Array.from({ length: 50 }, () => rawCall(url, {})),
        );
        expect(answers.every((answer) => answer.status === 401)).toBe(true);
      }
      const { status, body } = await rawCall(url, {
        Authorization: `Bearer ${token}`,
      });
      expect(status).toBe(200);
      expect(body).toContain(openIds(userB)[0]);
      // A second a line, as the synchronous log would wait, is minutes.
      expect(performance.now() - began).toBeLessThan(20_000);

      // Read once the exit is under way: the lines that waited come out,
      // the last of them the stop's.
      let ended = false;
      exited.then(() => {
        ended = true;
      });
      child.kill("SIGTERM");
      await sleep(200);
      let text = "";
      for (let last = false; !last; ) {
        // Whatever it wrote is in the pipe once it is gone.
        last = ended;
        text += readAvailable(fifo);
        await sleep(5);
      }
      expect(await exited).toBe(0);
      const lines = logLines(text);
      expect(lines.length).toBeGreaterThan(1500);
      expect(lines.at(-1)).toMatchObject({ event: "stop" });
    } finally {
      child.kill("SIGKILL");
      await exited;
      closeSync(log);
    }
  });
});
