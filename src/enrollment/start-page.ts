// The page from the server's configuration and the outside world. Loaded
// only when the page is on, as `open.ts` is.

import type { ProviderConfig } from "../auth/oidc-config.js";
import { createOidcSignIn } from "../auth/oidc-sign-in.js";
import { createGate } from "../limits.js";
import { adminRoutes } from "./admin-routes.js";
import type { ProviderEnrollConfig } from "./config.js";
import { linksOf } from "./links.js";
import { createPage, type EnrollmentPage, type PageDeps } from "./page.js";
import { createPendingSeal } from "./pending-sign-in.js";
import { providerMethod } from "./provider-method.js";
import { judge } from "./rule.js";

/** How many codes are traded at once; each for 5 seconds at most. */
const MAX_TRADES = 8;

export interface StartPageDeps
  extends Omit<
    PageDeps,
    "publicUrl" | "waysIn" | "asNow" | "serverUrl" | "details"
  > {
  readonly fetch: typeof globalThis.fetch;
}

/** What the page needs of the settings: not what makes a sealer, for one. */
export type PageSettings = Pick<
  ProviderEnrollConfig,
  "client" | "scopes" | "rule" | "serverUrl" | "details"
>;

export function startPage(
  { client, scopes, rule, serverUrl, details }: PageSettings,
  { issuer, claim, publicUrl }: ProviderConfig,
  { fetch, ...deps }: StartPageDeps,
): EnrollmentPage {
  const { redirectUri } = linksOf(publicUrl, deps.browserUrl);
  return createPage({
    ...deps,
    publicUrl,
    serverUrl,
    details,
    waysIn: (kit) => ({
      ...providerMethod({
        ...kit,
        signIn: createOidcSignIn(
          { issuer, client, redirectUri, scopes },
          { fetch, now: deps.now },
        ),
        pending: createPendingSeal(deps),
        trades: createGate(MAX_TRADES),
        // Who someone is, as at MCP's path in the `oidc` mode.
        judge: (claims) => judge(claims, { issuer, claim }, rule),
      }),
      users: adminRoutes({ ...deps, serverUrl, ...kit }),
    }),
  });
}
