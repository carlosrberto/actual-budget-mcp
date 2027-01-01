// The page of a server that people sign in to with a passkey, alone or beside a
// provider (start-both-page.ts). Loaded only then, as it loads what checks
// passkeys.

import { createGate, createLine } from "../limits.js";
import { createAsked } from "../passkeys/asked.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import type { Provider } from "../passkeys/provider-links.js";
import { createWebauthn, type RelyingParty } from "../passkeys/webauthn.js";
import { accountHolders } from "./account-holders.js";
import { accountPeople } from "./account-people.js";
import type { EnrollConfig } from "./config.js";
import { confirmRoutes } from "./confirm-routes.js";
import { joinRoutes } from "./join-routes.js";
import { createPage, type EnrollmentPage, type PageDeps } from "./page.js";
import { createAsking, type Purpose } from "./passkey-asking.js";
import { createPasskeyChecks } from "./passkey-checks.js";
import { passkeyMethod } from "./passkey-method.js";
import {
  createProviderAccounts,
  type ProviderAccounts,
} from "./provider-accounts.js";
import {
  type Goal,
  type ProviderRoutesDeps,
  providerRoutes,
} from "./provider-routes.js";
import type { ProviderTrip } from "./provider-trip.js";
import { recoverRoutes } from "./recover-routes.js";
import { createSentForms } from "./sent-forms.js";
import type { Session } from "./sessions.js";
import { signInAddress } from "./sign-in.js";
import { signInOptionsRoutes } from "./sign-in-options-routes.js";
import { usersRoutes } from "./users-routes.js";

/**
 * How many passkeys are checked at once. It is no more than some arithmetic;
 * this is for a stranger who sends them as fast as they can.
 */
const MAX_CHECKS = 8;
/**
 * Recovery codes, each of which takes 32 MiB and some 60 ms. Two at once, as
 * they hold two of the four threads that Node has for this and for reading
 * files. Twenty more are then done in under a second, or in some five on a
 * small computer: whoever would wait for longer is told to try again. It is for
 * a burst. A flood that goes on keeps the line full, and only the proxy, which
 * sees where each comes from, can hold that back.
 */
const CODES_LINE = { atOnce: 2, waiting: 20, waitMs: 5_000 };
/**
 * New sets of them, eight codes each: some half a second, one at a time, on a
 * thread that isn't one of those two. Only someone with a good link or signed
 * in asks for one, so few wait.
 */
const NEW_CODES_LINE = { atOnce: 1, waiting: 5, waitMs: 15_000 };

export type StartPasskeysPageDeps = Omit<
  PageDeps,
  "waysIn" | "asNow" | "hasAccounts" | "serverUrl" | "details"
> & { readonly kept: KeptPasskeys };

export type PasskeysPageSettings = Pick<
  EnrollConfig,
  "serverUrl" | "details"
> & { readonly passkeys: RelyingParty };

/** The provider that people may sign in at too. */
export interface ProviderToo extends Pick<ProviderRoutesDeps, "judge"> {
  readonly trip: ProviderTrip<Goal>;
  readonly provider: Provider;
}

export function startPasskeysPage(
  config: PasskeysPageSettings,
  { kept, ...deps }: StartPasskeysPageDeps,
  too: ProviderToo | null = null,
): EnrollmentPage {
  const webauthn = createWebauthn(config.passkeys);
  const holders = accountHolders({
    accounts: kept.accounts,
    people: deps.people,
    file: deps.file,
    providerLinks: too === null ? null : kept.providerLinks,
  });
  const providerAccounts: ProviderAccounts | null =
    too === null
      ? null
      : createProviderAccounts({
          ...deps,
          kept,
          holders,
          connections: deps.apps?.connections ?? null,
          provider: too.provider,
        });
  const linkOf = (id: string) => providerAccounts?.linkOf(id) ?? null;
  const asking = createAsking({ asked: createAsked<Purpose>(deps), webauthn });
  const gate = createGate(MAX_CHECKS);
  const passkeys = createPasskeyChecks({
    kept,
    webauthn,
    asking,
    gate,
    holders,
  });
  const sentForms = createSentForms(deps);
  const newCodesLine = createLine(NEW_CODES_LINE);
  const makeCodes = async () =>
    (await newCodesLine.run(kept.codes.make))?.done ?? null;
  return createPage({
    ...deps,
    serverUrl: config.serverUrl,
    details: config.details,
    hasAccounts: true,
    asNow: holders.asNow,
    waysIn(kit) {
      const common = {
        ...deps,
        ...kit,
        serverUrl: config.serverUrl,
        kept,
        asking,
        passkeys,
        holders,
        sentForms,
        makeCodes,
        providerAccounts,
        linkOf,
      };
      const confirm = confirmRoutes({
        ...common,
        canUseProvider: ({ visitor, personId }: Session) =>
          (providerAccounts?.identityOf(visitor, personId) ?? null) !== null,
      });
      const method = passkeyMethod({
        ...common,
        providerSignIn:
          too === null
            ? null
            : signInAddress({ signIn: kit.links.signInAtProvider }),
      });
      return {
        firstPage: method.firstPage,
        routes: new Map([
          ...method.routes,
          ...joinRoutes(common),
          ...recoverRoutes({ ...common, codesLine: createLine(CODES_LINE) }),
          ...confirm.routes,
          ...signInOptionsRoutes({ ...common, confirm }),
          ...(too === null || providerAccounts === null
            ? []
            : providerRoutes({
                ...common,
                ...too,
                accounts: providerAccounts,
                confirm,
              })),
        ]),
        users: usersRoutes({
          ...common,
          origin: config.passkeys.origin,
          confirm,
          hasProvider: too !== null,
          users: accountPeople(common),
        }),
      };
    },
  });
}
