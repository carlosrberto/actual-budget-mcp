// A list of people a test can change while it is being asked, as an
// enrolled person's row can be.

import type {
  Found,
  Identity,
  PeopleList,
  Person,
  PersonBudget,
} from "../principals/directory.js";

/** A budget nothing is opened for: its spec fails the test that asks. */
export function fakeBudget(more: Partial<PersonBudget> = {}): PersonBudget {
  return {
    id: "b-0",
    name: null,
    writes: false,
    stamp: "0",
    workerSpec: () => {
      throw new Error("no worker is started in this test");
    },
    ...more,
  };
}

/** A person with one such budget. */
export function fakePerson(
  id: string,
  more: Partial<PersonBudget> = {},
): Person {
  return { id, budgets: [fakeBudget(more)] };
}

/** A person with several, each called `<its id> of <the person's>`. */
export function fakePersonWith(
  id: string,
  budgets: readonly (Partial<PersonBudget> & { readonly id: string })[],
): Person {
  return {
    id,
    budgets: budgets.map((more) =>
      fakeBudget({ name: `${more.id} of ${id}`, ...more }),
    ),
  };
}

export const found = (person: Person): Found => ({ kind: "person", person });

export interface FakeList extends PeopleList {
  /** What it answers for an id or, as text, an identity's value: nobody if unset. */
  readonly answers: Map<string, Found>;
  /** Every identity it was asked for. */
  readonly asked: Identity[];
}

export function fakeList(answers: Record<string, Found> = {}): FakeList {
  const known = new Map(Object.entries(answers));
  const asked: Identity[] = [];
  const answer = (key: unknown): Found =>
    (typeof key === "string" ? known.get(key) : undefined) ?? { kind: "none" };
  return {
    answers: known,
    asked,
    find(identity) {
      asked.push(identity);
      return answer(identity.value);
    },
    byId: answer,
  };
}
