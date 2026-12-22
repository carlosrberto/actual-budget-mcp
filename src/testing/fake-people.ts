// A list of people a test can change while it is being asked, as an
// enrolled person's row can be.

import type {
  Found,
  Identity,
  PeopleList,
  Person,
} from "../principals/directory.js";

/** A person nothing is opened for: their spec fails the test that asks. */
export function fakePerson(id: string, more: Partial<Person> = {}): Person {
  return {
    id,
    writes: false,
    revision: 0,
    workerSpec: () => {
      throw new Error("no worker is started in this test");
    },
    ...more,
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
