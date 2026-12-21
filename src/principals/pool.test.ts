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
    const { pool, made } = setup([principal("ana"), principal("ben")]);
    expect(made).toEqual([]);
    const ana = pool.sourceFor("ana");
    const ben = pool.sourceFor("ben");
    const anaAgain = pool.sourceFor("ana");
    if (!ana.ok || !ben.ok || !anaAgain.ok) throw new Error("refused");
    expect(made.map((p) => p.id)).toEqual(["ana", "ben"]);
    expect(ana.source).not.toBe(ben.source);
    expect(anaAgain.source).toBe(ana.source);
    expect(ben.principal.syncId).toBe("sync-ben");
  });

  it("refuses an unknown principal without making anything", () => {
    const { pool, made } = setup([principal("ana")]);
    expect(pool.sourceFor("ben")).toEqual({ ok: false, reason: "unknown" });
    expect(made).toEqual([]);
  });

  it("refuses an ambiguous principal without making anything", () => {
    const { pool, made } = setup([principal("ana"), principal("ana", "other")]);
    expect(pool.sourceFor("ana")).toEqual({ ok: false, reason: "ambiguous" });
    expect(made).toEqual([]);
  });

  it("stops every source it made", async () => {
    const { pool, stopped } = setup([principal("ana"), principal("ben")]);
    pool.sourceFor("ana");
    pool.sourceFor("ben");
    await pool.stop();
    expect(stopped()).toBe(2);
  });

  it("gives a source that opens nothing to a request after the stop", async () => {
    const { pool, disposed } = setup([principal("ana")]);
    await pool.stop();
    expect(disposed()).toBe(0);
    expect(pool.sourceFor("ana").ok).toBe(true);
    expect(disposed()).toBe(1);
  });
});
