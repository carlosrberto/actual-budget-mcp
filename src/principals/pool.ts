// The people's budget sources: one per person, made the first time they
// are asked for, and kept while the person stays as they were. A request
// names a person; one that the directory doesn't find, or refuses, gets no
// source, so no worker is ever started for it.
//
// A source belongs to a person's id and revision (decision 0025). When the
// directory gives another revision, or no longer gives the person, the
// source made before is stopped: a read under way ends there, and a change
// as unconfirmed. The next one starts no worker until the last of the old
// is gone, so two copies of one budget never coexist.
//
// How a source is made (a worker per person, in production) is passed
// in, so the pool is tested with fakes.

import type { PeopleList, Person } from "./directory.js";
import type { WorkerSource } from "./worker-source.js";

export type PoolAnswer =
  | {
      readonly ok: true;
      readonly person: Person;
      readonly source: WorkerSource;
    }
  | { readonly ok: false; readonly reason: "unknown" | "ambiguous" }
  | {
      readonly ok: false;
      readonly reason: "refused" | "unavailable";
      readonly code: string;
    };

export interface PrincipalPool {
  /** The person's source as they are now, or why there is none. */
  sourceFor(id: string): PoolAnswer;
  /**
   * Stops a person's source, if there is one, and waits for its workers:
   * for whoever just changed them. The next request makes another.
   */
  drop(id: string): Promise<void>;
  /**
   * Stops every source, and waits for their workers. One asked for
   * afterwards (a request still arriving over HTTP) opens nothing.
   */
  stop(): Promise<void>;
}

/** `after` is when the workers of the person's source before this are gone. */
export type MakeSource = (
  person: Person,
  after: Promise<void> | undefined,
) => WorkerSource;

interface Kept {
  readonly revision: number;
  readonly source: WorkerSource;
}

export function createPrincipalPool(
  people: Pick<PeopleList, "byId">,
  makeSource: MakeSource,
): PrincipalPool {
  const sources = new Map<string, Kept>();
  /** The sources stopped whose workers may still be there, by person. */
  const stopping = new Map<string, Promise<void>>();
  let stopped = false;

  const drop = (id: string): Promise<void> => {
    const before = stopping.get(id);
    const kept = sources.get(id);
    if (kept === undefined) return before ?? Promise.resolve();
    sources.delete(id);
    const gone = Promise.allSettled([before, kept.source.stop()]).then(() => {
      if (stopping.get(id) === gone) stopping.delete(id);
    });
    stopping.set(id, gone);
    return gone;
  };

  return {
    sourceFor(id) {
      const found = people.byId(id);
      if (found.kind === "unavailable") {
        // It says nothing of the person: a read under way may end.
        return { ok: false, reason: "unavailable", code: found.code };
      }
      if (found.kind !== "person") {
        void drop(id);
        if (found.kind === "refused") {
          return { ok: false, reason: "refused", code: found.code };
        }
        return {
          ok: false,
          reason: found.kind === "none" ? "unknown" : "ambiguous",
        };
      }
      const { person } = found;
      const kept = sources.get(id);
      if (kept?.revision === person.revision) {
        return { ok: true, person, source: kept.source };
      }
      void drop(id);
      const source = makeSource(person, stopping.get(id));
      sources.set(id, { revision: person.revision, source });
      if (stopped) source.dispose();
      return { ok: true, person, source };
    },
    drop,
    async stop() {
      stopped = true;
      await Promise.all([...sources.keys()].map(drop));
      await Promise.all(stopping.values());
    },
  };
}
