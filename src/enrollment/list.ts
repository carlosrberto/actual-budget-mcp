// The enrolled people as one of the directory's lists (decision 0025):
// read from the database at each request, so a change here or by an admin
// is there for the next one.

import { ActualError } from "../actual/errors.js";
import type { Log } from "../log/index.js";
import type { Found, PeopleList } from "../principals/directory.js";
import { credentialOf, type EnrolledPerson, type People } from "./people.js";
import type { Sealer } from "./seal.js";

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
    const code = refusalOf(person, serverUrl);
    if (code !== null) return { kind: "refused", code };
    const { id, writes, revision, stored } = person;
    const enrolled = person;
    return {
      kind: "person",
      person: {
        id,
        writes,
        revision,
        workerSpec() {
          const credential = credentialOf(enrolled, sealer);
          if (credential === null || stored === null) {
            log.write({
              level: "error",
              event: "enroll",
              outcome: "failed",
              code: "seal-broken",
              principal: id,
              message:
                "This person's row in the database was changed or damaged: it doesn't open. They can enroll again.",
            });
            throw new ActualError("credential-unreadable");
          }
          const { apiKey, encryptionPassword } = credential;
          return {
            serverUrl,
            syncId: stored.syncId,
            apiKey: { value: apiKey },
            ...(encryptionPassword === undefined
              ? {}
              : { encryptionPassword: { value: encryptionPassword } }),
          };
        },
      },
    };
  };

  return {
    find({ issuer, claim, value }) {
      // Who enrolled is one person, never one of a list's (decision 0023):
      // a claim that is a list is of a group, whoever is in it.
      if (typeof value !== "string") return { kind: "none" };
      return found(() => people.find({ issuer, claim, identity: value }));
    },
    byId: (id) => found(() => people.byId(id)),
  };
}
