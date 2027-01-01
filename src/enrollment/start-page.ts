// The page from the server's configuration and the outside world. Loaded
// only when the page is on, as `open.ts` is.

import type { ProviderConfig } from "../auth/oidc-config.js";
import { createOidcSignIn } from "../auth/oidc-sign-in.js";
import type { ProviderEnrollConfig } from "./config.js";
import { linksOf } from "./links.js";
import { createPage, type EnrollmentPage, type PageDeps } from "./page.js";

export interface StartPageDeps
  extends Omit<
    PageDeps,
    "publicUrl" | "identity" | "rule" | "signIn" | "serverUrl" | "details"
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
    identity: { issuer, claim },
    rule,
    serverUrl,
    details,
    signIn: createOidcSignIn(
      { issuer, client, redirectUri, scopes },
      { fetch, now: deps.now },
    ),
  });
}
