// The page of a server that people sign in to with a passkey, and no provider.
// Loaded only then, as it loads what checks passkeys.

import { createGate } from "../limits.js";
import { createAsked } from "../passkeys/asked.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import { createWebauthn } from "../passkeys/webauthn.js";
import { accountHolders } from "./account-holders.js";
import type { PasskeysEnrollConfig } from "./config.js";
import { joinRoutes } from "./join-routes.js";
import { createPage, type EnrollmentPage, type PageDeps } from "./page.js";
import { createAsking, type Purpose } from "./passkey-asking.js";
import { passkeyMethod } from "./passkey-method.js";

/**
 * How many passkeys are checked at once. It is no more than some arithmetic;
 * this is for a stranger who sends them as fast as they can.
 */
const MAX_CHECKS = 8;

export type StartPasskeysPageDeps = Omit<
  PageDeps,
  "waysIn" | "asNow" | "serverUrl" | "details"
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
  const checks = createGate(MAX_CHECKS);
  return createPage({
    ...deps,
    serverUrl: config.serverUrl,
    details: config.details,
    asNow: holders.asNow,
    waysIn(kit) {
      const common = { ...kit, kept, webauthn, asking, checks, holders };
      return {
        signIn: passkeyMethod(common),
        routes: joinRoutes({ ...common, people: deps.people, log: deps.log }),
      };
    },
  });
}
