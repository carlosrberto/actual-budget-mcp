// What the page knows of AI apps, in the mode where this server gives them
// tokens (decision 0054): the requests that wait for someone's answer, the
// apps people connected, and those an admin added. Types alone: nothing that
// makes a token is loaded with the page.

import type { AppRows } from "../connections/app-rows.js";
import type { AuthorizationServer } from "../connections/authorization-server.js";
import type {
  Connections,
  ListedConnection,
} from "../connections/connections.js";
import { identityKey } from "../connections/holder.js";
import type { PeopleList } from "../principals/directory.js";
import type { PersonLookup } from "./sign-in.js";
import type { Visitor } from "./visitor.js";

export interface PageApps {
  readonly server: Pick<
    AuthorizationServer,
    "requestOf" | "allow" | "refuse" | "forget"
  >;
  readonly connections: Pick<Connections, "listOf" | "endOf" | "endAllOf">;
  readonly rows: Pick<AppRows, "allAdded" | "add" | "remove">;
  /** How long an app stays connected, at most. */
  readonly connectionDays: number;
}

export interface HolderLookup {
  /** The people of the principals file. */
  readonly file: Pick<PeopleList, "find">;
  readonly lookup: PersonLookup;
}

export const identityOf = ({ who }: Visitor) => ({
  issuer: who.issuer,
  claim: who.claim,
  value: who.identity,
});

/**
 * By which ids someone has apps: their own, and the one the principals file
 * has for them, which is first, as that is who they are served as.
 */
export function holderIds(
  visitor: Visitor,
  { file, lookup }: HolderLookup,
): readonly [string, ...string[]] {
  const inFile = file.find(identityOf(visitor));
  const own = lookup.personOf(visitor.who);
  return inFile.kind === "person" ? [inFile.person.id, own] : [own];
}

/** An app someone connected, and by which of their ids. */
export interface TheirApp extends ListedConnection {
  readonly holder: string;
}

/**
 * The apps someone connected. An id in the principals file may have been
 * another person's: what that one connected isn't theirs.
 */
export function appsOf(
  visitor: Visitor,
  connections: Pick<Connections, "listOf">,
  deps: HolderLookup,
): readonly TheirApp[] {
  const identity = identityKey(identityOf(visitor));
  return holderIds(visitor, deps).flatMap((holder) =>
    connections
      .listOf(holder)
      .filter((one) => one.identity === identity)
      .map((one) => ({ ...one, holder })),
  );
}
