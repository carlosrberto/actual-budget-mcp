// The people's budget sources: one per budget of each person, made the
// first time the person is asked for, and kept while the budget stays as it
// was. A request names a person; one that the directory doesn't find, or
// refuses, gets no source, so no worker is ever started for it.
//
// A source belongs to a person, one of their budgets and its stamp
// (decisions 0025 and 0036). When the directory gives another stamp, or no
// longer gives the budget or the person, the source made before is stopped:
// a read under way ends there, and a change as unconfirmed. The person's
// other budgets go on. The next source made starts no worker until the last
// of the old is gone, so two copies of one budget never coexist.
//
// How a source is made (a worker per read, in production) is passed in, so
// the pool is tested with fakes.

import { budgetsProblem } from "./budget-names.js";
import type { PeopleList, Person, PersonBudget } from "./directory.js";
import type { WorkerSource } from "./worker-source.js";

/** One of a person's budgets, and the source that reaches it alone. */
export interface ServedBudget {
  readonly budget: PersonBudget;
  readonly source: WorkerSource;
}

export type PoolAnswer =
  | {
      readonly ok: true;
      readonly person: Person;
      /**
       * Their budgets, in their list's order: this very array until one is
       * added, removed, renamed or otherwise another.
       */
      readonly budgets: readonly ServedBudget[];
    }
  | { readonly ok: false; readonly reason: "unknown" | "ambiguous" }
  | {
      readonly ok: false;
      readonly reason: "refused" | "unavailable";
      readonly code: string;
    };

export interface PrincipalPool {
  /** The person's sources as they are now, or why there is none. */
  sourcesFor(id: string): PoolAnswer;
  /**
   * Stops a person's sources, if there are any, and waits for their
   * workers: for whoever just stopped or removed them. The next request
   * makes others.
   */
  drop(id: string): Promise<void>;
  /**
   * Asks the directory for the person now, if they have sources: those of
   * a budget that went or changed are stopped, as the next request would,
   * and waited for; the others go on (decision 0042). For whoever just
   * changed one budget of theirs. Makes none for someone who has none, who
   * has nothing to stop.
   */
  refresh(id: string): Promise<void>;
  /**
   * Stops every source, and waits for their workers. One asked for
   * afterwards (a request still arriving over HTTP) opens nothing.
   */
  stop(): Promise<void>;
}

/** `after` is when the workers of the person's sources stopped before are gone. */
export type MakeSource = (
  budget: PersonBudget,
  after: Promise<void> | undefined,
) => WorkerSource;

/**
 * Asked once per person, for what makes the sources of all their budgets:
 * so that they can share something, such as their line of reads.
 */
export type SourcesOf = (personId: string) => MakeSource;

interface Kept {
  readonly make: MakeSource;
  readonly budgets: readonly ServedBudget[];
}

/** Whether a source made for one serves the other. */
const sameToWorkers = (a: PersonBudget, b: PersonBudget) =>
  a.id === b.id && a.stamp === b.stamp && a.writes === b.writes;

const sameList = (kept: readonly ServedBudget[], now: Person["budgets"]) =>
  kept.length === now.length &&
  now.every((budget, index) => {
    const before = kept[index]?.budget;
    return (
      before !== undefined &&
      sameToWorkers(before, budget) &&
      before.name === budget.name
    );
  });

export function createPrincipalPool(
  people: Pick<PeopleList, "byId">,
  sourcesOf: SourcesOf,
): PrincipalPool {
  const served = new Map<string, Kept>();
  /** When the sources stopped have no worker left, by person. */
  const stopping = new Map<string, Promise<void>>();
  let stopped = false;

  /** Stops these, and answers once every one stopped for them is gone. */
  const end = (id: string, ending: readonly ServedBudget[]): Promise<void> => {
    const before = stopping.get(id);
    if (ending.length === 0) return before ?? Promise.resolve();
    const gone = Promise.allSettled([
      before,
      ...ending.map(({ source }) => source.stop()),
    ]).then(() => {
      if (stopping.get(id) === gone) stopping.delete(id);
    });
    stopping.set(id, gone);
    return gone;
  };

  const drop = (id: string): Promise<void> => {
    const kept = served.get(id);
    served.delete(id);
    return end(id, kept?.budgets ?? []);
  };

  /** The person's sources, those still good kept and the others stopped. */
  const update = ({ id, budgets }: Person): readonly ServedBudget[] => {
    const kept = served.get(id);
    if (kept !== undefined && sameList(kept.budgets, budgets)) {
      return kept.budgets;
    }
    const make = kept?.make ?? sourcesOf(id);
    const before = kept?.budgets ?? [];
    const good = budgets.map((budget) =>
      before.find((one) => sameToWorkers(one.budget, budget)),
    );
    void end(
      id,
      before.filter((one) => !good.includes(one)),
    );
    const after = stopping.get(id);
    const now = budgets.map((budget, index): ServedBudget => {
      const source = good[index]?.source;
      if (source !== undefined) return { budget, source };
      const made = make(budget, after);
      if (stopped) made.dispose();
      return { budget, source: made };
    });
    served.set(id, { make, budgets: now });
    return now;
  };

  const sourcesFor = (id: string): PoolAnswer => {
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
    if (budgetsProblem(person.budgets) !== null) {
      // Whatever gave them: a call could reach the wrong one.
      void drop(id);
      return { ok: false, reason: "refused", code: "budgets-unclear" };
    }
    return { ok: true, person, budgets: update(person) };
  };

  return {
    sourcesFor,
    drop,
    refresh(id) {
      if (served.has(id)) sourcesFor(id);
      return stopping.get(id) ?? Promise.resolve();
    },
    async stop() {
      stopped = true;
      await Promise.all([...served.keys()].map(drop));
      await Promise.all(stopping.values());
    },
  };
}
