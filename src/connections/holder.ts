// Whose a connection is: a person's id, and who that person was at the
// provider when they allowed it. Both have to be as they were. An enrolled
// person's id is made from who they are, but one of the principals file is a
// name that whoever runs the server chose, and may give to someone else.
//
// Someone may be known here by an account of this server's own (`hasAccount`),
// and not by a provider: what they connected is theirs whichever provider
// there is, or with none.

import { createHash } from "node:crypto";
import type {
  Identity,
  PeopleList,
  Person,
  PersonIdentity,
} from "../principals/directory.js";
import type { Connection } from "./connections.js";

type Provider = Omit<Identity, "value">;

const digest = (...parts: readonly string[]): string =>
  createHash("sha256").update(JSON.stringify(parts)).digest("base64url");

const providerKey = ({ issuer, claim }: Provider) => digest(issuer, claim);

/**
 * Of who someone is, a text that is the same only for the same. Its first part
 * is the provider's, so that another person can be told from another provider.
 */
export const identityKey = (identity: PersonIdentity): string => {
  const { issuer, claim, value } = identity;
  return `${providerKey(identity)}.${digest(issuer, claim, value)}`;
};

const isOfProvider = (key: string, provider: Provider): boolean =>
  key.startsWith(`${providerKey(provider)}.`);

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
  /**
   * The provider people sign in with now, and the claim that says who; null
   * when there is none.
   */
  readonly provider: Provider | null;
  /** Whether this person has an account here; left out where nobody has. */
  readonly hasAccount?: ((personId: string) => boolean) | undefined;
}

/**
 * Who has a connection now. Asked for by their id and then by who they are,
 * which has to be the same one person: someone in the principals file who
 * enrolled too is two here, and is refused as anywhere else (decision 0025).
 *
 * One made with another provider, or another claim, is refused and not gone:
 * it may be a mistake in a setting, and what is gone is removed for good.
 */
export function holderOf(
  connection: Pick<Connection, "personId" | "identity">,
  { people, provider, hasAccount }: HolderDeps,
): Holder {
  const byId = people.byId(connection.personId);
  const isOfNow =
    (provider !== null && isOfProvider(connection.identity, provider)) ||
    hasAccount?.(connection.personId) === true;
  if (byId.kind !== "none" && !isOfNow) {
    return { kind: "refused", code: "provider-changed" };
  }
  const identity = byId.kind === "person" ? byId.person.identity : undefined;
  if (
    byId.kind === "person" &&
    (identity === undefined || identityKey(identity) !== connection.identity)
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
