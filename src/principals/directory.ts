// Who may be served, asked at each request (decision 0025): one answer
// over several lists of people. The principals file is a list, read at
// start (`fileList`); another may change while the server runs, which is
// why nothing here is kept, and why a person has a stamp.
//
// No list wins over another. Someone found in two is a refusal, as two
// entries of one list are: either choice would some day open the budget
// that wasn't meant. A list that can't be read now answers `unavailable`,
// which is never "nobody": whoever isn't found in the others can't be
// told apart from someone in it.

import { type Principal, type PrincipalMap, resolvePrincipal } from "./map.js";
import type { WorkerSpec } from "./protocol.js";

/** Who someone is at the identity provider. */
export interface Identity {
  readonly issuer: string;
  /** The claim's name, or its JSON Pointer when it is inside another. */
  readonly claim: string;
  /**
   * What the claim says. A list, such as groups, is kept as one, whatever
   * its length: its values are names of things a person has, not theirs
   * alone, and a list of people may refuse to match them.
   */
  readonly value: string | readonly string[];
}

/** What a person's worker is told of them; the rest is the server's. */
export type PersonSpec = Omit<WorkerSpec, "writes" | "tempRoot">;

/** One person, as their list has them now. */
export interface Person {
  readonly id: string;
  /** Whether their budget may be changed (decision 0019). */
  readonly writes: boolean;
  /**
   * Another one whenever anything that matters to a worker is another,
   * whoever changed it: compared, and never read.
   */
  readonly stamp: string;
  /**
   * What their worker needs. Called as each worker starts, and not kept,
   * so that a stored credential is opened only then (decision 0021).
   * Throws an ActualError when it can't be had.
   */
  readonly workerSpec: () => PersonSpec;
}

export type Found =
  | { readonly kind: "person"; readonly person: Person }
  | { readonly kind: "none" }
  /** More than one match: a refusal, never a pick. */
  | { readonly kind: "several" }
  /** Known, and not served: `code` says why, for the log. */
  | { readonly kind: "refused"; readonly code: string }
  /** The list can't be read now: `code` says which, for the log. */
  | { readonly kind: "unavailable"; readonly code: string };

/** Never throws: a list that fails says `unavailable`. */
export interface PeopleList {
  /** Who has this identity. */
  find(identity: Identity): Found;
  byId(id: string): Found;
}

/** One answer from several: see above. */
export function oneOf(answers: readonly Found[]): Found {
  const matches = answers.filter(
    ({ kind }) => kind === "person" || kind === "refused",
  );
  if (matches.length > 1 || answers.some(({ kind }) => kind === "several")) {
    return { kind: "several" };
  }
  return (
    matches[0] ??
    answers.find(({ kind }) => kind === "unavailable") ?? { kind: "none" }
  );
}

/** The lists as one. */
export function createDirectory(lists: readonly PeopleList[]): PeopleList {
  return {
    find: (identity) => oneOf(lists.map((list) => list.find(identity))),
    byId: (id) => oneOf(lists.map((list) => list.byId(id))),
  };
}

/** The file is read once, so its people never change while the server runs. */
const FILE_STAMP = "file";

/**
 * The people of the principals file (or the one person of the
 * environment). An entry says only the value of the claim: the issuer and
 * the claim are whichever the server is configured with. A list matches
 * whoever has one of its values, so an entry may be a group (decision
 * 0016).
 */
export function fileList(map: PrincipalMap): PeopleList {
  return {
    find({ value }) {
      const values = new Set(typeof value === "string" ? [value] : value);
      return oneOf(
        map.principals
          .filter(
            ({ oidcIdentity }) =>
              oidcIdentity !== undefined && values.has(oidcIdentity),
          )
          .map(foundInFile),
      );
    },
    byId(id) {
      const answer = resolvePrincipal(map, id);
      if (answer.ok) return foundInFile(answer.principal);
      return { kind: answer.reason === "unknown" ? "none" : "several" };
    },
  };
}

function foundInFile(principal: Principal): Found {
  const { id, writes, serverUrl, syncId, apiKey, encryptionPassword } =
    principal;
  return {
    kind: "person",
    person: {
      id,
      writes,
      stamp: FILE_STAMP,
      // Its secrets are refs, never read here when they are files.
      workerSpec: () => ({
        serverUrl,
        syncId,
        apiKey,
        ...(encryptionPassword === undefined ? {} : { encryptionPassword }),
      }),
    },
  };
}
