// The page of a server that people sign in to with a passkey or at a provider:
// the one for passkeys, with the provider beside them. Loaded only then.

import { claimName } from "../auth/claim.js";
import type { ProviderConfig } from "../auth/oidc-config.js";
import type { PasskeysEnrollConfig, ProviderEnrollConfig } from "./config.js";
import type { EnrollmentPage } from "./page.js";
import type { Goal } from "./provider-routes.js";
import { createProviderTrip } from "./provider-trip.js";
import { judge } from "./rule.js";
import {
  type StartPasskeysPageDeps,
  startPasskeysPage,
} from "./start-passkeys-page.js";

export function startBothPage(
  config: Pick<PasskeysEnrollConfig, "passkeys" | "serverUrl" | "details"> &
    Pick<ProviderEnrollConfig, "client" | "scopes" | "rule">,
  provider: ProviderConfig,
  {
    fetch,
    ...deps
  }: StartPasskeysPageDeps & { readonly fetch: typeof globalThis.fetch },
): EnrollmentPage {
  const { issuer, claim } = provider;
  return startPasskeysPage(config, deps, {
    trip: createProviderTrip<Goal>(config, provider, { ...deps, fetch }),
    judge: (claims) => judge(claims, provider, config.rule),
    provider: { issuer, claim: claimName(claim) },
  });
}
