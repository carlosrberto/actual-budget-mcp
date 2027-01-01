// Links that let someone make a passkey: the first admin's, an invitation, a
// reset by an admin, and the command's for an admin who is locked out. Each
// works once and for a while. Its secret is shown once, to whoever asked for
// it, and only its SHA-256 is kept: with 256 random bits, nobody finds the one
// from the other.

import { createHash } from "node:crypto";
import type { Database } from "../storage/database.js";
import type { RowSealer } from "../storage/row-seal.js";
import { type SealedRow, sealedTable } from "../storage/sealed-table.js";
import { secondsOf } from "./time.js";

const HOUR_S = 60 * 60;

/** How long each kind is good for. */
const LASTS_S = {
  "first-admin": HOUR_S,
  "admin-recovery": HOUR_S,
  invitation: 24 * HOUR_S,
  reset: 24 * HOUR_S,
} as const;

export type LinkKind = keyof typeof LASTS_S;

export interface Link {
  /** To name it by: it isn't what opens it. */
  readonly id: string;
  readonly hash: string;
  readonly kind: LinkKind;
  /** Whose passkey it makes; null for someone new. */
  readonly personId: string | null;
  /** What the admin called someone new. */
  readonly name: string | null;
  /** The admin who made it; null for the command. */
  readonly madeBy: string | null;
  readonly createdAt: number;
  readonly endsAt: number;
}

export type LinkFor =
  | { readonly kind: "first-admin" }
  | { readonly kind: "admin-recovery"; readonly personId: string }
  | {
      readonly kind: "invitation";
      readonly name: string;
      readonly madeBy: string;
    }
  | {
      readonly kind: "reset";
      readonly personId: string;
      readonly madeBy: string;
    };

/** Every call may throw, when the database can't be read or written. */
export interface Links {
  /**
   * Makes one, in place of the one before for the same person, or for the
   * first admin. `secret` is what goes after the `#`.
   */
  make(what: LinkFor): { readonly secret: string; readonly link: Link };
  /** One that is still good, by its secret. */
  open(secret: string): Link | null;
  /** The same, by its hash. */
  find(hash: string): Link | null;
  /** Uses it up; false when it isn't there any more. */
  spend(hash: string): boolean;
  /** The invitations that are still good, the first made before. */
  invitations(): readonly Link[];
  /** An invitation, by its id; whether it was there. */
  cancelInvitation(id: string): boolean;
  /** All that this admin made, who is none any more. */
  cancelMadeBy(personId: string): void;
  /** All that would let this person in. */
  cancelFor(personId: string): void;
}

export interface LinksDeps {
  readonly database: Database;
  readonly sealer: RowSealer;
  readonly random: (size: number) => Buffer;
  readonly now: () => Date;
}

const ID_BYTES = 12;
const SECRET_BYTES = 32;
/** 32 bytes in base64url. */
const WHOLE_SECRET = /^[\w-]{43}$/;

/** Whether it can be a link's secret at all, and not a part of one. */
export const isWholeSecret = (secret: string): boolean =>
  WHOLE_SECRET.test(secret);

const COLUMNS = [
  "id",
  "hash",
  "kind",
  "person_id",
  "name",
  "made_by",
  "created_at",
  "ends_at",
] as const;
type Row = SealedRow<(typeof COLUMNS)[number]>;

const hashOf = (secret: string) =>
  createHash("sha256").update(secret).digest("base64url");

export const linksTable = (deps: Pick<LinksDeps, "database" | "sealer">) =>
  sealedTable("links", COLUMNS, deps);

const FIRST_ADMINS = "kind = 'first-admin'";

/**
 * The ids of the sealing keys that say which key file is the server's. That of
 * a first admin's link doesn't: the command makes it while nothing else may be
 * sealed, with whatever key file it is given.
 */
export const linkKeyIds = (links: ReturnType<typeof linksTable>) =>
  links.keyIds(`NOT (${FIRST_ADMINS})`);

/** Removes a first admin's link that no key of now sealed; how many. */
export const removeUnknownFirst = (
  links: ReturnType<typeof linksTable>,
  isKnown: (keyId: string) => boolean,
): number =>
  links
    .keyIds(FIRST_ADMINS)
    .filter((keyId) => !isKnown(keyId))
    .reduce(
      (count, keyId) =>
        count + links.remove(`${FIRST_ADMINS} AND key_id = :keyId`, { keyId }),
      0,
    );

export function createLinks(deps: LinksDeps): Links {
  const { random, now } = deps;
  const links = linksTable(deps);
  const nowS = () => secondsOf(now());

  const good = (row: Row | null): Link | null => {
    const link = row === null ? null : linkFrom(row);
    return link !== null && link.endsAt > nowS() ? link : null;
  };
  const find = (hash: string) => good(links.one("hash = :hash", { hash }));
  const cancelFor = (personId: string) => {
    links.remove("person_id = :personId", { personId });
  };

  return {
    make(what) {
      const at = nowS();
      // What is over is refused as it is read: this only takes it away.
      links.remove("ends_at <= :at", { at });
      if ("personId" in what) cancelFor(what.personId);
      if (what.kind === "first-admin") {
        links.remove(FIRST_ADMINS, {});
      }
      const secret = random(SECRET_BYTES).toString("base64url");
      const link: Link = {
        id: random(ID_BYTES).toString("hex"),
        hash: hashOf(secret),
        kind: what.kind,
        personId: "personId" in what ? what.personId : null,
        name: "name" in what ? what.name : null,
        madeBy: "madeBy" in what ? what.madeBy : null,
        createdAt: at,
        endsAt: at + LASTS_S[what.kind],
      };
      links.add({
        id: link.id,
        hash: link.hash,
        kind: link.kind,
        person_id: link.personId,
        name: link.name,
        made_by: link.madeBy,
        created_at: link.createdAt,
        ends_at: link.endsAt,
      });
      return { secret, link };
    },

    open: (secret) => find(hashOf(secret)),
    find,
    spend: (hash) => links.remove("hash = :hash", { hash }) > 0,

    invitations: () =>
      links
        .all("WHERE kind = 'invitation' ORDER BY created_at, rowid")
        .map(good)
        .filter((link) => link !== null),
    cancelInvitation: (id) =>
      links.remove("id = :id AND kind = 'invitation'", { id }) > 0,
    cancelMadeBy(personId) {
      links.remove("made_by = :personId", { personId });
    },
    cancelFor,
  };
}

const textOrNull = (value: Row[keyof Row]) =>
  value === null ? null : String(value);

function linkFrom(row: Row): Link {
  return {
    id: String(row.id),
    hash: String(row.hash),
    // Whole, so one that this server wrote.
    kind: String(row.kind) as LinkKind,
    personId: textOrNull(row.person_id),
    name: textOrNull(row.name),
    madeBy: textOrNull(row.made_by),
    createdAt: Number(row.created_at),
    endsAt: Number(row.ends_at),
  };
}
