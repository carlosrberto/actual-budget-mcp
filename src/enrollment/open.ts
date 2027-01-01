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
import type { PeopleList } from "../principals/directory.js";
import type { PrincipalMap } from "../principals/map.js";
import {
  type Database,
  openDatabase,
  type Updated,
} from "../storage/database.js";
import type { RandomBytes } from "../storage/key-file.js";
import { DatabaseError, type DatabaseProblem } from "../storage/problems.js";
import { ConfigError } from "../variables.js";
import type { EnrollConfig } from "./config.js";
import { enrolledList } from "./list.js";
import { MIGRATIONS } from "./migrations.js";
import { createPeople, type People } from "./people.js";
import type { Sealer } from "./seal.js";
import { ENROLL_ENV } from "./variables.js";

export interface Enrolled {
  readonly people: People;
  /** The same people, for the directory. */
  readonly list: PeopleList;
  /** The apps people connected; null in a mode with no tokens of our own. */
  readonly kept: Kept | null;
  /** Closes the database, and lets another server have it. */
  close(): void;
}

/** The mode people sign in with; its tokens' lives, if they are our own. */
export interface SignedInAuth extends ProviderConfig {
  readonly lifetimes?: Lifetimes;
}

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
    warnOfOtherServers(people, config.serverUrl, log);
    warnOfBoth(people, auth, file, log);
    const { serverUrl } = config;
    const list = enrolledList({ people, sealer, serverUrl, log });
    return {
      people,
      list,
      kept: auth.lifetimes === undefined ? null : kept,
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
