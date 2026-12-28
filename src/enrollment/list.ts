// The enrolled people as one of the directory's lists (decision 0025):
// read from the database at each request, so a change here or by an admin
// is there for the next one.

import { ActualError } from "../actual/errors.js";
import type { Log } from "../log/index.js";
import { budgetId } from "../principals/budget-names.js";
import type {
  Found,
  PeopleList,
  PersonBudget,
} from "../principals/directory.js";
import { isIdentity } from "../principals/map.js";
import {
  credentialOf,
  type EnrolledPerson,
  type People,
  personId,
} from "./people.js";
import { type Sealer, sealDigest } from "./seal.js";

export interface EnrolledListDeps {
  readonly people: Pick<People, "find" | "byId">;
  readonly sealer: Pick<Sealer, "open">;
  /** The Actual server configured now: a key goes only where it was given for. */
  readonly serverUrl: string;
  readonly log: Log;
}

/** Why an enrolled person isn't served, or null when they are. */
export function refusalOf(
  person: EnrolledPerson,
  serverUrl: string,
): "person-disabled" | "server-changed" | null {
  if (person.disabled || person.stored === null) return "person-disabled";
  return person.serverUrl === serverUrl ? null : "server-changed";
}

/**
 * The row's revision, and a digest of all that its seal covers: a change
 * made in the file, by someone who leaves the revision alone, is one too.
 */
function stampOf({ revision, stored, ...to }: EnrolledPerson): string {
  if (stored === null) return `${revision}`;
  const { syncId, sealed } = stored;
  return `${revision} ${sealDigest({ ...to, syncId }, sealed)}`;
}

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
    if (person.id !== personId(person)) {
      return { kind: "refused", code: "seal-broken" };
    }
    const code = refusalOf(person, serverUrl);
    // Without a budget they are disabled, which was refused above.
    if (code !== null || person.stored === null) {
      return { kind: "refused", code: code ?? "person-disabled" };
    }
    const { id, stored } = person;
    return {
      kind: "person",
      person: { id, budgets: [budgetOf(person, stored.syncId)] },
    };
  };

  /** The one budget a row has. */
  const budgetOf = (person: EnrolledPerson, syncId: string): PersonBudget => ({
    id: budgetId(syncId),
    name: null,
    writes: person.writes,
    stamp: stampOf(person),
    workerSpec() {
      const credential = credentialOf(person, sealer);
      if (credential === null) {
        log.write({
          level: "error",
          event: "enroll",
          outcome: "failed",
          code: "seal-broken",
          principal: person.id,
          message:
            "This person's row in the database was changed or damaged: it doesn't open. They can enroll again.",
        });
        throw new ActualError("credential-unreadable");
      }
      const { apiKey, encryptionPassword } = credential;
      return {
        serverUrl,
        syncId,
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
