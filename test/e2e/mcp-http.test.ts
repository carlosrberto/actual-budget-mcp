// The built server over real HTTP, for Ana and Ben at once: each token
// reaches its own person's budget and no other; one person's reads take
// turns while the other's go on; and every refusal comes before a
// worker starts or Actual is asked.

import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COPY_PREFIX } from "../../src/actual/copies.js";
import { ENV } from "../../src/config.js";
import { DEFAULT_MAX_WAITING } from "../../src/principals/worker-source.js";
import { MAX_BODY_BYTES } from "../../src/transport/http.js";
import {
  DOWNLOAD_PATH,
  type HoldProxy,
  startHoldProxy,
} from "../harness/hold-proxy.js";
import { context, tempRoot } from "./helpers.js";
import {
  connect,
  type Deployment,
  deployment,
  type HttpServer,
  rawCall,
  startHttp,
} from "./http.js";
import { leakedSecrets, logLines, runToExit } from "./mcp.js";

const { ana, ben, serverUrl } = context();

let proxy: HoldProxy;
let place: Deployment;
let server: HttpServer;
let anas: string;
let bens: string;

beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  place = await deployment(proxy.url);
  anas = await place.tokenFor("ana");
  bens = await place.tokenFor("ben");
  server = await startHttp(place.env);
});

afterAll(async () => {
  await server?.stop();
  await proxy?.close();
});

const list = (client: Client) =>
  client.callTool({ name: "list_accounts", arguments: {} });

function idsOf(result: Awaited<ReturnType<typeof list>>): string[] {
  expect(result.isError).toBeFalsy();
  const { accounts } = result.structuredContent as unknown as {
    accounts: { id: string }[];
  };
  return accounts.map((account) => account.id).sort();
}

/** Every open account of a person's budget; Ana's wallet is closed. */
const openIds = (person: typeof ana) =>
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
    ["ana", false],
    ["ben", false],
    ["ana", true],
    ["ben", true],
  ])("%s, over the 2026-07-28 protocol: %s", async (who, modern) => {
    const [token, person] = who === "ana" ? [anas, ana] : [bens, ben];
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
      await connect(server.url, anas),
      await connect(server.url, bens),
    ];
    const { held } = proxy.holdNext(DOWNLOAD_PATH);
    let answered = false;
    const waiting = list(a).finally(() => {
      answered = true;
    });
    await held;
    expect(idsOf(await list(b))).toEqual(openIds(ben));
    expect(answered).toBe(false);
    proxy.release();
    expect(idsOf(await waiting)).toEqual(openIds(ana));
    await Promise.all([a.close(), b.close()]);
  });

  it("one person's burst takes turns in one line, and past it is busy", async () => {
    // Two clients with one token: the line is the person's, not a client's.
    const clients = [
      await connect(server.url, anas),
      await connect(server.url, anas),
    ] as const;
    const before = workerStarts();
    const { held } = proxy.holdNext(DOWNLOAD_PATH);
    const first = list(clients[0]);
    await held;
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
    expect(idsOf(await first)).toEqual(openIds(ana));
    const answers = (await Promise.all(burst)).filter((r) => !r.isError);
    expect(answers).toHaveLength(DEFAULT_MAX_WAITING);
    for (const answer of answers) expect(idsOf(answer)).toEqual(openIds(ana));
    await Promise.all(clients.map((client) => client.close()));
  });
});

/** Runs `ask`, which must reach neither a worker nor Actual. */
async function untouched(ask: () => Promise<void>): Promise<void> {
  const [workers, requests] = [workerStarts(), proxy.requests.length];
  await ask();
  expect(workerStarts()).toBe(workers);
  expect(proxy.requests.length).toBe(requests);
}

const lastCode = () => logLines(server.stderr()).at(-1)?.code;

describe("refused before any worker or Actual", () => {
  it("no token: a 401 whose challenge has no error", () =>
    untouched(async () => {
      const answer = await rawCall(server.url, {});
      expect(answer.status).toBe(401);
      expect(answer.headers.get("www-authenticate")).toBe(
        'Bearer realm="actual-budget-mcp"',
      );
      expect(lastCode()).toBe("no-token");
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
      expect(lastCode()).toBe(code);
    }),
  );

  it("a person's Actual key, which is not a token here", () =>
    untouched(async () => {
      const answer = await rawCall(server.url, {
        Authorization: `Bearer ${ana.apiKey}`,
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
            headers: { Authorization: [`Bearer ${anas}`, `Bearer ${bens}`] },
          },
          (incoming) => resolve(incoming.resume().statusCode),
        );
        outgoing.on("error", reject);
        outgoing.end("{}");
      });
      expect(status).toBe(401);
      expect(lastCode()).toBe("malformed-token");
    }));

  it("a good token from a page on another site", () =>
    untouched(async () => {
      const answer = await rawCall(server.url, {
        Authorization: `Bearer ${anas}`,
        Origin: "https://evil.example",
      });
      expect(answer.status).toBe(403);
    }));

  it("a body over the limit, with a good token", () =>
    untouched(async () => {
      const answer = await rawCall(
        server.url,
        { Authorization: `Bearer ${anas}` },
        "x".repeat(MAX_BODY_BYTES + 1),
      );
      expect(answer.status).toBe(413);
    }));

  it("a token revoked while the server runs", async () => {
    const token = await place.tokenFor("ana");
    const ask = () => rawCall(server.url, { Authorization: `Bearer ${token}` });
    const before = await ask();
    expect(before.status).toBe(200);
    await before.text();
    const { stdout } = await place.token("list");
    const id = stdout.trim().split("\n").at(-1)?.split("\t")[0] ?? "";
    await place.token("revoke", id);
    await untouched(async () => {
      expect((await ask()).status).toBe(401);
    });
    // The others still work.
    const others = await rawCall(server.url, {
      Authorization: `Bearer ${anas}`,
    });
    expect(others.status).toBe(200);
    await others.text();
  });

  it("everyone, with a 503, while the tokens file can't be used", async () => {
    const good = await readFile(place.tokensPath, "utf8");
    const ask = () => rawCall(server.url, { Authorization: `Bearer ${anas}` });
    await untouched(async () => {
      await writeFile(place.tokensPath, "{");
      expect((await ask()).status).toBe(503);
      expect(lastCode()).toBe("tokens-file-unusable");
      await rename(place.tokensPath, `${place.tokensPath}.away`);
      expect((await ask()).status).toBe(503);
    });
    await writeFile(place.tokensPath, good);
    const again = await ask();
    expect(again.status).toBe(200);
    await again.text();
  });

  it("a token for someone the running server doesn't have", async () => {
    const good = await readFile(place.tokensPath, "utf8");
    await writeFile(place.tokensPath, good.replaceAll('"ana"', '"cleo"'));
    await untouched(async () => {
      const answer = await rawCall(server.url, {
        Authorization: `Bearer ${anas}`,
      });
      expect(answer.status).toBe(403);
      expect(lastCode()).toBe("unknown-principal");
    });
    await writeFile(place.tokensPath, good);
  });
});

describe("no token and no secret", () => {
  it("is in the log, or in the tokens file; stdout is empty", async () => {
    const secrets = [
      anas,
      bens,
      ana.apiKey,
      ben.apiKey,
      ben.encryptionPassword ?? "",
    ];
    expect(leakedSecrets(server.stderr(), secrets)).toEqual([]);
    expect(
      leakedSecrets(await readFile(place.tokensPath, "utf8"), secrets),
    ).toEqual([]);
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
    await other.tokenFor("ben");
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
    expect(stderr).toMatch(/is for \\"ben\\", who isn't in/);
  });
});

describe("stopped in the middle of a read", () => {
  it("ends the worker, removes its copy and exits, leaving no one waiting", async () => {
    const dir = await tempRoot();
    const other = await deployment(proxy.url);
    const token = await other.tokenFor("ana");
    const stopping = await startHttp({ ...other.env, TMPDIR: dir });
    const copies = async () =>
      (await readdir(dir)).filter((name) => name.startsWith(COPY_PREFIX));
    const { held } = proxy.holdNext(DOWNLOAD_PATH);
    const call = rawCall(stopping.url, { Authorization: `Bearer ${token}` })
      .then((answer) => answer.text())
      .catch(() => "cut off");
    await held;
    expect(await copies()).toHaveLength(1);
    expect(await stopping.stop()).toBe(0);
    await call;
    expect(await copies()).toEqual([]);
    expect(await readdir(join(other.dir))).toContain("tokens.json");
    proxy.release();
  });
});
