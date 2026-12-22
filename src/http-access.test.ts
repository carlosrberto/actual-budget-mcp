// Access with a fake auth mode over the real pool: a person's requests
// reach their own source's handler, and a refusal makes no source.

import { describe, expect, it } from "vitest";
import type { Authentication, RequestHeaders } from "./auth/types.js";
import { createAccess } from "./http-access.js";
import type { Principal } from "./principals/map.js";
import { createPrincipalPool } from "./principals/pool.js";
import type { WorkerSource } from "./principals/worker-source.js";

const principal = (id: string): Principal => ({
  id,
  serverUrl: "https://actual.example.test",
  syncId: `sync-${id}`,
  apiKey: { file: `/secrets/${id}` },
  writes: id === "user-b",
});

function setup(
  ids: string[],
  answer: Authentication | ((headers: RequestHeaders) => Authentication),
) {
  const sources = new Map<WorkerSource, string>();
  const handlers: string[] = [];
  const pool = createPrincipalPool({ principals: ids.map(principal) }, (p) => {
    const source: WorkerSource = {
      open: () => Promise.reject(new Error("not opened here")),
      openToEdit: () => Promise.reject(new Error("not opened here")),
      dispose: () => undefined,
      stop: async () => undefined,
    };
    sources.set(source, p.id);
    return source;
  });
  const access = createAccess({
    authenticator: {
      authenticate: async (headers) =>
        typeof answer === "function" ? answer(headers) : answer,
    },
    pool,
    makeHandler: ({ id, writes }, source) => {
      const own = `${id} over ${sources.get(source as WorkerSource)}`;
      handlers.push(writes ? `${own}, with writes` : own);
      return { handle: async () => undefined, close: async () => undefined };
    },
  });
  return { access, handlers, made: () => sources.size };
}

describe("access over HTTP", () => {
  it("gives a person one handler, over their own source, and keeps it", async () => {
    const { access, handlers } = setup(["user-a", "user-b"], {
      kind: "person",
      principalId: "user-b",
    });
    const first = await access({});
    expect(first.kind).toBe("allowed");
    expect(await access({})).toEqual(first);
    expect(handlers).toEqual(["user-b over user-b, with writes"]);
  });

  it("never gives one person the handler made for another", async () => {
    const { access, handlers } = setup(["user-a", "user-b"], (headers) => ({
      kind: "person",
      principalId: headers.who?.[0] ?? "",
    }));
    const asked = [];
    for (const who of ["user-a", "user-b", "user-a"]) {
      const answer = await access({ who: [who] });
      if (answer.kind !== "allowed") throw new Error("refused");
      asked.push(answer.handler);
    }
    // And whether they may write is their own setting too.
    expect(handlers).toEqual([
      "user-a over user-a",
      "user-b over user-b, with writes",
    ]);
    expect(asked[1]).not.toBe(asked[0]);
    expect(asked[2]).toBe(asked[0]);
  });

  it.each([
    { kind: "refused", code: "unknown-token", challenge: "Bearer" },
    { kind: "forbidden", code: "insufficient-scope", challenge: "Bearer" },
    { kind: "unavailable", code: "tokens-file-unusable" },
  ] as const)("passes on $kind, making no source", async (answer) => {
    const { access, handlers, made } = setup(["user-a"], answer);
    expect(await access({})).toEqual(answer);
    expect(made()).toBe(0);
    expect(handlers).toEqual([]);
  });

  it.each([
    [["user-a"], "unknown-principal"],
    [["user-c", "user-c"], "ambiguous-principal"],
  ])("forbids a person who is in %j not once", async (ids, code) => {
    const { access, made } = setup(ids, {
      kind: "person",
      principalId: "user-c",
    });
    expect(await access({})).toEqual({ kind: "forbidden", code });
    expect(made()).toBe(0);
  });
});
