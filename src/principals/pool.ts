// The principals' budget sources: one per principal, made the first
// time that principal is asked for, and kept. A request names a
// principal; one that matches no one, or more than one, is refused
// before any source is made, so no worker is ever started for it.
//
// How a source is made (a worker per person, in production) is passed
// in, so the pool is tested with fakes.

import { type Principal, type PrincipalMap, resolvePrincipal } from "./map.js";
import type { WorkerSource } from "./worker-source.js";

export type PoolAnswer =
  | {
      readonly ok: true;
      readonly principal: Principal;
      readonly source: WorkerSource;
    }
  | { readonly ok: false; readonly reason: "unknown" | "ambiguous" };

export interface PrincipalPool {
  /** The principal's source, made on first use, or why there is none. */
  sourceFor(id: string): PoolAnswer;
  /**
   * Stops every source, and waits for their workers. One asked for
   * afterwards (a request still arriving over HTTP) opens nothing.
   */
  stop(): Promise<void>;
}

export function createPrincipalPool(
  map: PrincipalMap,
  makeSource: (principal: Principal) => WorkerSource,
): PrincipalPool {
  const sources = new Map<string, WorkerSource>();
  let stopped = false;
  return {
    sourceFor(id) {
      const resolution = resolvePrincipal(map, id);
      if (!resolution.ok) return resolution;
      const { principal } = resolution;
      let source = sources.get(principal.id);
      if (source === undefined) {
        source = makeSource(principal);
        sources.set(principal.id, source);
        if (stopped) source.dispose();
      }
      return { ok: true, principal, source };
    },
    async stop() {
      stopped = true;
      await Promise.all([...sources.values()].map((source) => source.stop()));
    },
  };
}
