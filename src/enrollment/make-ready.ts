// What a start does with the people it finds, before anyone is served: accounts
// for those who had none, a refusal to start when someone would lose their only
// way in, and what the server admin should know. Each is a function of its own;
// `makeReady` says which are for the ways people sign in now.

import type { ProviderConfig } from "../auth/oidc-config.js";
import type { Kept } from "../connections/kept.js";
import type { Log } from "../log/index.js";
import { LOCAL_ISSUER } from "../passkeys/accounts.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import type { Provider } from "../passkeys/provider-links.js";
import type { PrincipalMap } from "../principals/map.js";
import { ConfigError } from "../variables.js";
import { type People, personId } from "./people.js";
import { providerIn, shownName } from "./rule.js";
import { ENROLL_ENV } from "./variables.js";

export function makeReady(
  {
    people,
    passkeys,
    kept,
  }: {
    readonly people: People;
    /** Null where nobody signs in with one. */
    readonly passkeys: KeptPasskeys | null;
    readonly kept: Kept;
  },
  {
    auth,
    file,
    serverUrl,
  }: {
    /** The provider, where people sign in at one. */
    readonly auth: ProviderConfig | { readonly issuer?: never };
    readonly file: PrincipalMap;
    readonly serverUrl: string;
  },
  log: Log,
): void {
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
  warnOfOtherServers(people, serverUrl, log);
  if (auth.issuer !== undefined) warnOfBoth(people, auth, file, log);
}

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
  provider: ProviderConfig,
  file: PrincipalMap,
  log: Log,
): void {
  for (const { id, oidcIdentity } of file.principals) {
    if (oidcIdentity === undefined) continue;
    const other = people.find({
      ...providerIn(provider),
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
