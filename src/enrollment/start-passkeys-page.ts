// The page of a server that people sign in to with a passkey, and no provider.
// Loaded only then, as it loads what checks passkeys.

import { createGate } from "../limits.js";
import { createAsked } from "../passkeys/asked.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import { createWebauthn } from "../passkeys/webauthn.js";
import { accountHolders } from "./account-holders.js";
import { accountPeople } from "./account-people.js";
import type { PasskeysEnrollConfig } from "./config.js";
import { confirmRoutes } from "./confirm-routes.js";
import { howYouSignInRoutes } from "./how-you-sign-in-routes.js";
import { joinRoutes } from "./join-routes.js";
import { createPage, type EnrollmentPage, type PageDeps } from "./page.js";
import { createAsking, type Purpose } from "./passkey-asking.js";
import { createPasskeyChecks } from "./passkey-checks.js";
import { passkeyMethod } from "./passkey-method.js";
import { recoverRoutes } from "./recover-routes.js";
import { createSentForms } from "./sent-forms.js";
import { usersRoutes } from "./users-routes.js";

/**
 * How many passkeys are checked at once. It is no more than some arithmetic;
 * this is for a stranger who sends them as fast as they can.
 */
const MAX_CHECKS = 8;
/** How many recovery codes: each takes 32 MiB for a moment. */
const MAX_CODES = 2;

export type StartPasskeysPageDeps = Omit<
  PageDeps,
  "waysIn" | "asNow" | "hasAccounts" | "serverUrl" | "details"
> & { readonly kept: KeptPasskeys };

export function startPasskeysPage(
  config: Pick<PasskeysEnrollConfig, "passkeys" | "serverUrl" | "details">,
  { kept, ...deps }: StartPasskeysPageDeps,
): EnrollmentPage {
  const webauthn = createWebauthn(config.passkeys);
  const holders = accountHolders({
    accounts: kept.accounts,
    people: deps.people,
  });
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
      };
      const confirm = confirmRoutes(common);
      return {
        signIn: passkeyMethod(common),
        routes: new Map([
          ...joinRoutes(common),
          ...recoverRoutes({ ...common, codesGate: createGate(MAX_CODES) }),
          ...confirm.routes,
          ...howYouSignInRoutes({ ...common, confirm }),
        ]),
        users: usersRoutes({
          ...common,
          origin: config.passkeys.origin,
          confirm,
          users: accountPeople(common),
        }),
      };
    },
  });
}
