// The pool: one source per principal, made on first use and kept; an
// id that matches no one, or two, is refused before any source is made.

import { describe, expect, it } from "vitest";
import type { Principal } from "./map.js";
import { createPrincipalPool } from "./pool.js";
import type { WorkerSource } from "./worker-source.js";

function principal(id: string, syncId = `sync-${id}`): Principal {
  return {
    id,
    serverUrl: "https://actual.example.test",
    syncId,
    apiKey: { file: `/secrets/${id}` },
    writes: false,
  };
}

function setup(principals: Principal[]) {
  const made: Principal[] = [];
  let stopped = 0;
  let disposed = 0;
  const pool = createPrincipalPool({ principals }, (p) => {
    made.push(p);
    const source: WorkerSource = {
      open: () => Promise.reject(new Error("not opened here")),
      openToEdit: () => Promise.reject(new Error("not opened here")),
      dispose: () => {
        disposed += 1;
      },
      stop: async () => {
        stopped += 1;
      },
    };
    return source;
  });
  return { pool, made, stopped: () => stopped, disposed: () => disposed };
}

describe("the principal pool", () => {
  it("makes each principal's own source on first use, and keeps it", () => {
    const { pool, made } = setup([principal("user-a"), principal("user-b")]);
    expect(made).toEqual([]);
    const userA = pool.sourceFor("user-a");
    const userB = pool.sourceFor("user-b");
    const userAAgain = pool.sourceFor("user-a");
    if (!userA.ok || !userB.ok || !userAAgain.ok) throw new Error("refused");
    expect(made.map((p) => p.id)).toEqual(["user-a", "user-b"]);
    expect(userA.source).not.toBe(userB.source);
    expect(userAAgain.source).toBe(userA.source);
    expect(userB.principal.syncId).toBe("sync-user-b");
  });

  it("refuses an unknown principal without making anything", () => {
    const { pool, made } = setup([principal("user-a")]);
    expect(pool.sourceFor("user-b")).toEqual({ ok: false, reason: "unknown" });
    expect(made).toEqual([]);
  });

  it("refuses an ambiguous principal without making anything", () => {
    const { pool, made } = setup([
      principal("user-a"),
      principal("user-a", "other"),
    ]);
    expect(pool.sourceFor("user-a")).toEqual({
      ok: false,
      reason: "ambiguous",
    });
    expect(made).toEqual([]);
  });

  it("stops every source it made", async () => {
    const { pool, stopped } = setup([principal("user-a"), principal("user-b")]);
    pool.sourceFor("user-a");
    pool.sourceFor("user-b");
    await pool.stop();
    expect(stopped()).toBe(2);
  });

  it("gives a source that opens nothing to a request after the stop", async () => {
    const { pool, disposed } = setup([principal("user-a")]);
    await pool.stop();
    expect(disposed()).toBe(0);
    expect(pool.sourceFor("user-a").ok).toBe(true);
    expect(disposed()).toBe(1);
  });
});
