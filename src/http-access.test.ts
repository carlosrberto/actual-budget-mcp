// Access with a fake auth mode over the real pool: a person's requests
// reach their own source's handler, and a refusal makes no source.

import { describe, expect, it } from "vitest";
import type { Authentication, RequestHeaders } from "./auth/types.js";
import { createAccess } from "./http-access.js";
import { createPrincipalPool } from "./principals/pool.js";
import type { WorkerSource } from "./principals/worker-source.js";
import { fakeList, fakePerson, found } from "./testing/fake-people.js";

const person = (id: string, stamp = "0") =>
  found(fakePerson(id, { writes: id === "user-b", stamp }));

function setup(
  ids: string[],
  answer: Authentication | ((headers: RequestHeaders) => Authentication),
) {
  const sources = new Map<WorkerSource, string>();
  const handlers: string[] = [];
  const people = fakeList(
    Object.fromEntries(ids.map((id) => [id, person(id)])),
  );
  const pool = createPrincipalPool(people, (personId) => (budget) => {
    const source: WorkerSource = {
      open: () => Promise.reject(new Error("not opened here")),
      openToEdit: () => Promise.reject(new Error("not opened here")),
      dispose: () => undefined,
      stop: async () => undefined,
    };
    sources.set(source, `${personId}'s ${budget.id}`);
    return source;
  });
  const access = createAccess({
    authenticator: {
      authenticate: async (headers) =>
        typeof answer === "function" ? answer(headers) : answer,
    },
    pool,
    makeHandler: (id, budgets) => {
      const over = budgets.map(({ budget, source }) => {
        const own = sources.get(source);
        return budget.writes ? `${own}, with writes` : own;
      });
      handlers.push(`${id} over ${over.join(" and ")}`);
      return { handle: async () => undefined, close: async () => undefined };
    },
  });
  return { access, people, handlers, made: () => sources.size };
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
    expect(handlers).toEqual(["user-b over user-b's b-0, with writes"]);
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
      "user-a over user-a's b-0",
      "user-b over user-b's b-0, with writes",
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

  it("makes another handler for a person who changed, over their new source", async () => {
    const { access, people, handlers, made } = setup(["user-a"], {
      kind: "person",
      principalId: "user-a",
    });
    const before = await access({});
    people.answers.set("user-a", person("user-a", "1"));
    const after = await access({});
    if (before.kind !== "allowed" || after.kind !== "allowed") {
      throw new Error("refused");
    }
    expect(after.handler).not.toBe(before.handler);
    expect(await access({})).toEqual(after);
    expect(handlers).toHaveLength(2);
    expect(made()).toBe(2);
  });

  it.each([
    [{ kind: "none" }, { kind: "forbidden", code: "unknown-principal" }],
    [{ kind: "several" }, { kind: "forbidden", code: "ambiguous-principal" }],
    [
      { kind: "refused", code: "person-disabled" },
      { kind: "forbidden", code: "person-disabled" },
    ],
    [
      { kind: "unavailable", code: "list-unreadable" },
      { kind: "unavailable", code: "list-unreadable" },
    ],
  ] as const)(
    "serves nobody the directory says %j of",
    async (says, answer) => {
      const { access, people, handlers, made } = setup([], {
        kind: "person",
        principalId: "user-c",
      });
      people.answers.set("user-c", says);
      expect(await access({})).toEqual(answer);
      expect(made()).toBe(0);
      expect(handlers).toEqual([]);
    },
  );
});
