// The enrolled people as the server starts with them: opens the database,
// seals again what an older key sealed, and says what whoever runs the
// server should know. Loaded only when the page is on, as it loads
// `node:sqlite`.

import { claimName } from "../auth/claim.js";
import type { ProviderConfig } from "../auth/oidc-config.js";
import { type Kept, openKept } from "../connections/kept.js";
import {
  DEFAULT_CONNECTION_DAYS,
  DEFAULT_TOKEN_MINUTES,
  type Lifetimes,
  lifetimesOf,
} from "../connections/terms.js";
import type { Log } from "../log/index.js";
import { LOCAL_ISSUER } from "../passkeys/accounts.js";
import {
  type KeptPasskeys,
  openKeptPasskeys,
  openPasskeyRows,
  type PasskeyRows,
} from "../passkeys/kept.js";
import type { Provider } from "../passkeys/provider-links.js";
import type { PeopleList } from "../principals/directory.js";
import type { PrincipalMap } from "../principals/map.js";
import {
  type Database,
  openDatabase,
  type Updated,
} from "../storage/database.js";
import type { RandomBytes } from "../storage/key-file.js";
import { DatabaseError, type DatabaseProblem } from "../storage/problems.js";
import type { RowSealer } from "../storage/row-seal.js";
import { ConfigError } from "../variables.js";
import type { EnrollConfig } from "./config.js";
import { enrolledList } from "./list.js";
import { MIGRATIONS } from "./migrations.js";
import { createPeople, type People, personId } from "./people.js";
import { shownName } from "./rule.js";
import type { Sealer } from "./seal.js";
import { ENROLL_ENV } from "./variables.js";

export interface Enrolled {
  readonly people: People;
  /** The same people, for the directory. */
  readonly list: PeopleList;
  /** The apps people connected; null in a mode with no tokens of our own. */
  readonly kept: Kept | null;
  /** Those who sign in with a passkey; null where nobody does. */
  readonly passkeys: KeptPasskeys | null;
  /** Closes the database, and lets another server have it. */
  close(): void;
}

/** The mode people sign in with; its tokens' lives, if they are our own. */
export type SignedInAuth = {
  readonly publicUrl: string;
  readonly lifetimes?: Lifetimes;
} & (ProviderConfig | { readonly issuer?: never });

/** Only so that the rows can be read: they say nothing of when one is over. */
const DEFAULT_LIFETIMES = lifetimesOf({
  tokenMinutes: DEFAULT_TOKEN_MINUTES,
  connectionDays: DEFAULT_CONNECTION_DAYS,
});

export interface OpenDeps {
  readonly log: Log;
  readonly now: () => Date;
  readonly random: RandomBytes;
}

const PROBLEMS: Record<DatabaseProblem, string> = {
  unusable:
    "The database could not be opened or made: check its folder, and that this server's user can write there.",
  "in-use":
    "Another server has this database: each needs one of its own. If one is stopping, start this one again once it has.",
  "not-ours": "The file there is not a database of this server's.",
  newer:
    "A newer version of this server made this database; run that version, or go back to a backup from before it.",
};

/** Opens it all, or throws a ConfigError that says what to do. */
export function openEnrolled(
  config: EnrollConfig,
  auth: SignedInAuth,
  file: PrincipalMap,
  { log, now, random }: OpenDeps,
): Enrolled {
  let database: Database;
  try {
    database = openDatabase(config.databasePath, MIGRATIONS, (update) =>
      tellUpdated(update, log),
    );
  } catch (thrown) {
    if (!(thrown instanceof DatabaseError)) throw thrown;
    throw new ConfigError(
      `${ENROLL_ENV.database} is wrong. ${PROBLEMS[thrown.problem]}`,
    );
  }
  try {
    const sealer = config.sealerWith(random);
    const people = createPeople({ database, sealer, now });
    refuseUnknownKeys(people, sealer);
    sealAgain(people, log);
    const kept = openKept({
      database,
      sealer: config.rowSealer,
      resource: auth.publicUrl,
      lifetimes: auth.lifetimes ?? DEFAULT_LIFETIMES,
      now,
    });
    sealRowsAgain(kept, log);
    // Whatever people sign in with now: else a key's line, taken out
    // meanwhile, would take the accounts with it.
    const rows = openPasskeyRows({ database, sealer: config.rowSealer });
    refuseUnknownRowKeys(rows, config.rowSealer);
    removeUnknownFirst(rows, log);
    sealAccountsAgain(rows, log);
    const passkeys =
      config.passkeys === undefined
        ? null
        : openKeptPasskeys({
            database,
            sealer: config.rowSealer,
            rpId: config.passkeys.id,
            personIdOf: personId,
            random,
            now,
          });
    if (passkeys !== null) {
      if (auth.issuer === undefined) {
        stopForLockedOut(people, passkeys, kept, log);
      } else {
        giveAccounts(people, passkeys, providerIn(auth), log);
        warnOfLinkedInFile(passkeys, auth, file, log);
      }
      warnOfElsewhere(passkeys, log);
    } else if (auth.issuer !== undefined) {
      warnOfPasskeysOff(people, log);
    }
    warnOfOtherServers(people, config.serverUrl, log);
    if (auth.issuer !== undefined) warnOfBoth(people, auth, file, log);
    const { serverUrl } = config;
    const list = enrolledList({ people, sealer, serverUrl, log });
    return {
      people,
      list,
      kept: auth.lifetimes === undefined ? null : kept,
      passkeys,
      close: () => database.close(),
    };
  } catch (thrown) {
    database.close();
    if (thrown instanceof ConfigError) throw thrown;
    // SQLite's own: a damaged file, a full disk.
    throw new ConfigError(
      `${ENROLL_ENV.database} is wrong. The database could not be read or written; it may be damaged.`,
    );
  }
}

/**
 * A start updated the file an older version made: that version refuses it
 * now, so going back is to a backup made before (docs/enrolling.md).
 */
function tellUpdated({ from, to, compacted }: Updated, log: Log): void {
  log.write({
    level: "info",
    event: "start",
    code: "database-updated",
    message: `The enrollment database was updated from version ${from} to ${to} of its format. An older version of this server refuses it now: to go back to one, restore a backup made before.`,
  });
  if (!compacted) {
    log.write({
      level: "warn",
      event: "start",
      code: "database-not-compacted",
      message:
        "The enrollment database was updated, but not made smaller, which needs room for a copy of it. It works as it is.",
    });
  }
}

/** The wrong key file, or a line dropped before everything was sealed again. */
function refuseUnknownKeys(people: People, sealer: Sealer): void {
  const lost = people
    .all()
    .filter(({ budgets }) =>
      budgets.some(({ sealed }) => !sealer.knows(sealed.keyId)),
    );
  if (lost.length > 0) {
    throw new ConfigError(
      `${ENROLL_ENV.keyFile} is wrong. It doesn't have the key that sealed what ${lost.length} of the people enrolled gave; put back the line that was taken out, or the right file.`,
    );
  }
}

function sealAgain(people: People, log: Log): void {
  for (const principal of people.resealAll()) {
    log.write({
      level: "warn",
      event: "start",
      code: "seal-broken",
      principal,
      message:
        "A budget of this person's doesn't open, so it was not sealed with the new key. Remove them, or have them remove that budget and add it again, before the old key's line is taken out.",
    });
  }
}

/**
 * The connected apps' rows, whatever the mode: with another one now, they
 * wait, and the old key's line may be taken out meanwhile.
 */
function sealRowsAgain({ connections, appRows }: Kept, log: Log): void {
  const count = connections.resealAll() + appRows.resealAll();
  if (count === 0) return;
  log.write({
    level: "warn",
    event: "start",
    code: "connection-seal-broken",
    count,
    message:
      "These rows of connected apps aren't as this server wrote them, or their sealing key's line was taken out of the file too early. They let no one in: whose apps they were can connect them again.",
  });
}

/** As with the people's keys: without it, nobody could sign in. */
function refuseUnknownRowKeys(rows: PasskeyRows, sealer: RowSealer): void {
  if (rows.keyIds().every((id) => sealer.knows(id))) return;
  throw new ConfigError(
    `${ENROLL_ENV.keyFile} is wrong. It doesn't have the key that sealed the accounts of users with a passkey; put back the line that was taken out, or the right file.`,
  );
}

/**
 * The command was given another key file, before there was anything to compare
 * it with. Its link opens nothing, and alone it doesn't say that the key file
 * of now is the wrong one.
 */
function removeUnknownFirst(rows: PasskeyRows, log: Log): void {
  if (rows.removeUnknownFirst() === 0) return;
  log.write({
    level: "warn",
    event: "start",
    code: "first-admin-link-removed",
    message:
      "The link for the first admin was made with another sealing key than this server's, so it didn't work, and was removed. Check that ACTUAL_ENROLL_KEY_FILE is the right file, then make the link again with the command, with this server's own settings.",
  });
}

function sealAccountsAgain(rows: PasskeyRows, log: Log): void {
  const count = rows.resealAll();
  if (count === 0) return;
  log.write({
    level: "warn",
    event: "start",
    code: "account-seal-broken",
    count,
    message:
      "These rows of accounts, passkeys, recovery codes or links aren't as this server wrote them, and let no one in: make a new link for whoever can't sign in. If you changed the sealing key, keep the old key's line in the file.",
  });
}

const providerIn = ({ issuer, claim }: ProviderConfig): Provider => ({
  issuer,
  claim: claimName(claim),
});

/**
 * With passkeys alone, someone who signed in at a provider and has no passkey
 * has no way in, and their apps would stop. So it refuses, and says what to do:
 * a warning would be read once they ask why, and nothing is lost by refusing.
 * Whoever has no budget and no app loses nothing but their place on the list.
 */
function stopForLockedOut(
  people: People,
  { accounts, providerLinks }: KeptPasskeys,
  { connections }: Kept,
  log: Log,
): void {
  const enrolled = people.all();
  const isOfProvider = ({ issuer }: { issuer: string }) =>
    issuer !== LOCAL_ISSUER;
  const ofProvider = new Set([
    ...enrolled.filter(isOfProvider).map(({ id }) => id),
    ...accounts
      .all()
      .filter(isOfProvider)
      .map(({ personId: id }) => id),
    // Someone invited may have left only the provider's account as a way in.
    ...providerLinks.all().map(({ personId: id }) => id),
  ]);
  const out = [...ofProvider].filter((id) => !accounts.hasAnyPasskey(id));
  const withBudgets = new Set(
    enrolled.filter(({ budgets }) => budgets.length > 0).map(({ id }) => id),
  );
  const losing = out.filter(
    (id) => withBudgets.has(id) || connections.listOf(id).length > 0,
  ).length;
  if (losing > 0) {
    throw new ConfigError(
      `${ENROLL_ENV.signIn} can't be passkeys yet: ${losing} of the people in the database signed up at a provider and would have no way in. Set it to both, with the provider's settings, until each of them has added a passkey; to go on without them, remove them on the Users page first.`,
    );
  }
  if (out.length === 0) return;
  log.write({
    level: "warn",
    event: "start",
    code: "accounts-without-a-passkey",
    count: out.length,
    message:
      "These people signed in at a provider before, and have no passkey, so they can't sign in any more. None of them has a budget or a connected app. To let one in, invite them.",
  });
}

/**
 * With a provider and passkeys, everyone has an account. Whoever enrolled
 * while there was only the provider gets theirs now, as who they are there, and
 * linked to it: their budgets, their apps and whether they are disabled stay.
 */
function giveAccounts(
  people: People,
  { accounts, providerLinks, database }: KeptPasskeys,
  provider: Provider,
  log: Log,
): void {
  const { issuer, claim } = provider;
  database.transaction(() => {
    for (const person of people.all()) {
      const { id, identity } = person;
      const isTheirs =
        person.issuer === issuer &&
        person.claim === claim &&
        // A row given another id is nobody's (list.ts).
        id === personId(person);
      if (!isTheirs || accounts.isTaken(id)) continue;
      const who = { issuer, claim, identity };
      if (providerLinks.by(who) !== null) continue;
      const label = person.label || shownName(identity);
      accounts.addOf(who, label, new Date(person.createdAt));
      providerLinks.add({ ...who, personId: id, label, isAdminThere: false });
      // They enrolled, so the rule allowed them; their next sign-in says.
      providerLinks.setAllowed(id, true);
    }
  });
  const count = providerLinks.countElsewhere(provider);
  if (count === 0) return;
  log.write({
    level: "warn",
    event: "start",
    code: "links-of-another-provider",
    count,
    message:
      "These accounts are linked to another provider, or by another claim, and can't be signed in to at the one of now. Put the settings back, or have each person sign in with their passkey and link their account again.",
  });
}

/** One person by the file and another by their account: refused there. */
function warnOfLinkedInFile(
  { providerLinks }: KeptPasskeys,
  auth: ProviderConfig,
  file: PrincipalMap,
  log: Log,
): void {
  for (const { id, oidcIdentity } of file.principals) {
    if (oidcIdentity === undefined) continue;
    const who = { ...providerIn(auth), identity: oidcIdentity };
    const link = providerLinks.by(who);
    if (link === null || link === "broken") continue;
    if (link.personId === personId(who)) continue;
    log.write({
      level: "warn",
      event: "start",
      code: "in-file-and-linked",
      principal: id,
      ids: [link.personId],
      message:
        "This person is in the principals file, and the same account at the provider is linked to another one here, so signing in with it is refused. Take them out of the file, or have them unlink it.",
    });
  }
}

/** Back at a provider alone: who was invited is nobody there. */
function warnOfPasskeysOff(people: People, log: Log): void {
  const count = people
    .all()
    .filter(
      ({ issuer, budgets }) => issuer === LOCAL_ISSUER && budgets.length > 0,
    ).length;
  if (count === 0) return;
  log.write({
    level: "warn",
    event: "start",
    code: "passkeys-off",
    count,
    message: `These people have budgets and were invited to sign in with a passkey, which is off, so they can't sign in and their apps are refused. Nothing of theirs is deleted: it is there again with ${ENROLL_ENV.signIn} set to both.`,
  });
}

/** A passkey works only at the name it was made for. */
function warnOfElsewhere({ accounts }: KeptPasskeys, log: Log): void {
  const count = accounts.countElsewhere();
  if (count === 0) return;
  log.write({
    level: "warn",
    event: "start",
    code: "passkeys-of-another-address",
    count,
    message:
      "These passkeys were made for another address of this server, and don't work at the one it has now. Go back to that address, or make a new link for each person.",
  });
}

function warnOfOtherServers(people: People, serverUrl: string, log: Log): void {
  const count = people
    .all()
    .filter(({ budgets }) =>
      budgets.some((budget) => budget.serverUrl !== serverUrl),
    ).length;
  if (count === 0) return;
  log.write({
    level: "warn",
    event: "start",
    code: "server-changed",
    count,
    message: `${ENROLL_ENV.serverUrl} isn't the server these people gave a key for: they are refused until they give one again.`,
  });
}

/** Whoever is in both is refused, and the others aren't (decision 0025). */
function warnOfBoth(
  people: People,
  { issuer, claim }: ProviderConfig,
  file: PrincipalMap,
  log: Log,
): void {
  for (const { id, oidcIdentity } of file.principals) {
    if (oidcIdentity === undefined) continue;
    const other = people.find({
      issuer,
      claim: claimName(claim),
      identity: oidcIdentity,
    });
    if (other === null) continue;
    log.write({
      level: "warn",
      event: "start",
      code: "in-file-and-database",
      principal: id,
      ids: [other.id],
      message:
        "This person is in the principals file and has enrolled too, so they are refused. Take them out of one of the two.",
    });
  }
}
