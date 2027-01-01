// Whose a connection is: a person's id, and who that person was at the
// provider when they allowed it. Both have to be as they were. An enrolled
// person's id is made from who they are, but one of the principals file is a
// name that whoever runs the server chose, and may give to someone else.

import { createHash } from "node:crypto";
import type {
  Identity,
  PeopleList,
  Person,
  PersonIdentity,
} from "../principals/directory.js";
import type { Connection } from "./connections.js";

/** Of who someone is, a text that is the same only for the same. */
export const identityKey = ({ issuer, claim, value }: PersonIdentity): string =>
  createHash("sha256")
    .update(JSON.stringify([issuer, claim, value]))
    .digest("base64url");

export type Holder =
  | { readonly kind: "person"; readonly person: Person }
  /** Nobody has that id, or someone else does: it was never theirs. */
  | { readonly kind: "gone" }
  /** Theirs, and they aren't served now: `code` says why, for the log. */
  | { readonly kind: "refused"; readonly code: string }
  /** It can't be told now. */
  | { readonly kind: "unavailable"; readonly code: string };

export interface HolderDeps {
  readonly people: Pick<PeopleList, "byId" | "find">;
  /** The provider people sign in with now: one before it counts no more. */
  readonly provider: Omit<Identity, "value">;
}

/**
 * Who has a connection now. Asked for by their id and then by who they are,
 * which has to be the same one person: someone in the principals file who
 * enrolled too is two here, and is refused as anywhere else (decision 0025).
 */
export function holderOf(
  connection: Pick<Connection, "personId" | "identity">,
  { people, provider }: HolderDeps,
): Holder {
  const byId = people.byId(connection.personId);
  const identity = byId.kind === "person" ? byId.person.identity : undefined;
  if (
    byId.kind === "person" &&
    (identity === undefined ||
      identity.issuer !== provider.issuer ||
      identity.claim !== provider.claim ||
      identityKey(identity) !== connection.identity)
  ) {
    return { kind: "gone" };
  }
  const found = identity === undefined ? byId : people.find(identity);
  switch (found.kind) {
    case "person":
      return found.person.id === connection.personId ? found : { kind: "gone" };
    case "none":
      return { kind: "gone" };
    case "several":
      return { kind: "refused", code: "ambiguous-identity" };
    default:
      return found;
  }
}
