// The link that the server admin makes with a command, beside a running server:
// the first admin's, or a new passkey for an admin who can't sign in. Whoever
// can run it has the server's files, and so its sealing key: it gives them
// nothing they couldn't take.
//
// It writes one sealed row in a transaction of its own (`writeBeside`), which
// the server finds when the link is opened.

import { type KeptPasskeys, openKeptPasskeys } from "../passkeys/kept.js";
import { writeBeside } from "../storage/database.js";
import type { RandomBytes } from "../storage/key-file.js";
import { accountHolders } from "./account-holders.js";
import type { PasskeysEnrollConfig } from "./config.js";
import { linksOf } from "./links.js";
import { MIGRATIONS } from "./migrations.js";
import { createPeople, personId } from "./people.js";

export interface AdminLinkSettings {
  readonly config: Pick<
    PasskeysEnrollConfig,
    "databasePath" | "rowSealer" | "sealerWith" | "passkeys"
  >;
  readonly publicUrl: string;
  readonly browserUrl: string | null;
}

interface Admin {
  readonly id: string;
  readonly name: string;
}

export type AdminLink =
  | {
      readonly kind: "made";
      readonly address: string;
      /** Whose passkey it makes; null for the first admin. */
      readonly admin: Admin | null;
    }
  /** There are several, or none has the id given. */
  | {
      readonly kind: "which" | "no-such-admin";
      readonly admins: readonly Admin[];
    }
  /** The key file isn't the one the server seals with. */
  | { readonly kind: "other-key" };

/** Throws a BesideError when the database can't be written beside a server. */
export function makeAdminLink(
  { config, publicUrl, browserUrl }: AdminLinkSettings,
  id: string | undefined,
  { random, now }: { readonly random: RandomBytes; readonly now: () => Date },
): AdminLink {
  const { page, links } = linksOf(publicUrl, browserUrl);
  return writeBeside(config.databasePath, MIGRATIONS, (database) => {
    const kept: KeptPasskeys = openKeptPasskeys({
      database,
      sealer: config.rowSealer,
      rpId: config.passkeys.id,
      personIdOf: personId,
      random,
      now,
    });
    // Else nobody would seem to be an admin.
    if (!kept.keyIds().every((key) => config.rowSealer.knows(key))) {
      return { kind: "other-key" };
    }
    const people = createPeople({
      database,
      sealer: config.sealerWith(random),
      now,
    });
    const admins = accountHolders({ accounts: kept.accounts, people })
      .admins()
      .map(({ personId: own, name }) => ({ id: own, name }));
    const made = (secret: string, admin: Admin | null): AdminLink => ({
      kind: "made",
      address: `${page.origin}${links.join}#${secret}`,
      admin,
    });
    if (admins.length === 0 && id === undefined) {
      return made(kept.links.make({ kind: "first-admin" }).secret, null);
    }
    if (admins.length > 1 && id === undefined) return { kind: "which", admins };
    const admin =
      id === undefined ? admins[0] : admins.find((one) => one.id === id);
    if (admin === undefined) return { kind: "no-such-admin", admins };
    const { secret } = kept.links.make({
      kind: "admin-recovery",
      personId: admin.id,
    });
    return made(secret, admin);
  });
}
