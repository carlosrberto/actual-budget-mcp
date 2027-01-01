// The enrolled people as one of the directory's lists (decision 0025):
// read from the database at each request, so a change here or by an admin
// is there for the next one.

import { ActualError } from "../actual/errors.js";
import type { Log } from "../log/index.js";
import { budgetId, budgetName } from "../principals/budget-names.js";
import type {
  Found,
  PeopleList,
  PersonBudget,
} from "../principals/directory.js";
import { isIdentity } from "../principals/map.js";
import {
  credentialOf,
  type EnrolledBudget,
  type EnrolledPerson,
  type People,
  personId,
  sealedTo,
} from "./people.js";
import { type Sealer, sealDigest } from "./seal.js";

export interface EnrolledListDeps {
  readonly people: Pick<People, "find" | "byId">;
  readonly sealer: Pick<Sealer, "open">;
  /** The Actual server configured now: a key goes only where it was given for. */
  readonly serverUrl: string;
  readonly log: Log;
}

/**
 * Why an enrolled person isn't served, or null when they are. A budget whose
 * key was given for another server stops them all: serving the others would
 * take it from their client's list without a word (decision 0042).
 */
export function refusalOf(
  person: EnrolledPerson,
  serverUrl: string,
): "person-disabled" | "server-changed" | null {
  if (person.disabled || person.budgets.length === 0) return "person-disabled";
  return person.budgets.every((budget) => budget.serverUrl === serverUrl)
    ? null
    : "server-changed";
}

/**
 * The budget's revision, and a digest of all that its seal covers: a change
 * made in the file, by someone who leaves the revision alone, is one too.
 */
function stampOf(person: EnrolledPerson, budget: EnrolledBudget): string {
  return `${budget.revision} ${sealDigest(sealedTo(person, budget), budget.sealed)}`;
}

/** Whether every name is one the page could have kept. */
const hasNamesAsKept = ({ budgets }: EnrolledPerson) =>
  budgets.every(({ name }) => name === null || budgetName(name) === name);

export function enrolledList(deps: EnrolledListDeps): PeopleList {
  const { people, sealer, serverUrl, log } = deps;

  const found = (read: () => EnrolledPerson | null): Found => {
    let person: EnrolledPerson | null;
    try {
      person = read();
    } catch {
      return { kind: "unavailable", code: "enrollment-unreadable" };
    }
    if (person === null) return { kind: "none" };
    // Whoever finds a row by who they are must find their own: given to
    // someone else, or with another's id, it is nobody's.
    if (person.id !== personId(person) || !hasNamesAsKept(person)) {
      return { kind: "refused", code: "seal-broken" };
    }
    const code = refusalOf(person, serverUrl);
    if (code !== null) return { kind: "refused", code };
    const { id, budgets, issuer, claim, identity } = person;
    return {
      kind: "person",
      person: {
        id,
        budgets: budgets.map((one) => budgetOf(person, one)),
        identity: { issuer, claim, value: identity },
      },
    };
  };

  const budgetOf = (
    person: EnrolledPerson,
    budget: EnrolledBudget,
  ): PersonBudget => ({
    id: budgetId(budget.syncId),
    name: budget.name,
    writes: budget.writes,
    stamp: stampOf(person, budget),
    workerSpec() {
      const credential = credentialOf(person, budget, sealer);
      if (credential === null) {
        log.write({
          level: "error",
          event: "enroll",
          outcome: "failed",
          code: "seal-broken",
          principal: person.id,
          budget: budgetId(budget.syncId),
          message:
            "This budget's row in the database was changed or damaged: it doesn't open. They can remove it, and add it again.",
        });
        throw new ActualError("credential-unreadable");
      }
      const { apiKey, encryptionPassword } = credential;
      return {
        serverUrl,
        syncId: budget.syncId,
        apiKey: { value: apiKey },
        ...(encryptionPassword === undefined
          ? {}
          : { encryptionPassword: { value: encryptionPassword } }),
      };
    },
  });
  return {
    find({ issuer, claim, value }) {
      // Who enrolled is one person, never one of a list's (decision 0023):
      // a claim that is a list is of a group, whoever is in it.
      if (typeof value !== "string" || !isIdentity(value)) {
        return { kind: "none" };
      }
      return found(() => people.find({ issuer, claim, identity: value }));
    },
    byId: (id) => found(() => people.byId(id)),
  };
}
