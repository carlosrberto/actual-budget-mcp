// The page from the server's configuration and the outside world. Loaded
// only when the page is on, as `open.ts` is.

import type { ProviderConfig } from "../auth/oidc-config.js";
import { adminRoutes } from "./admin-routes.js";
import type { ProviderEnrollConfig } from "./config.js";
import { createPage, type EnrollmentPage, type PageDeps } from "./page.js";
import { providerMethod } from "./provider-method.js";
import { createProviderTrip } from "./provider-trip.js";
import { judge } from "./rule.js";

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
  settings: PageSettings,
  provider: ProviderConfig,
  { fetch, ...deps }: StartPageDeps,
): EnrollmentPage {
  const { serverUrl } = settings;
  return createPage({
    ...deps,
    publicUrl: provider.publicUrl,
    serverUrl,
    details: settings.details,
    waysIn: (kit) => ({
      ...providerMethod({
        ...kit,
        trip: createProviderTrip(settings, provider, { ...deps, fetch }),
        // Who someone is, as at MCP's path in the `oidc` mode.
        judge: (claims) => judge(claims, provider, settings.rule),
      }),
      users: adminRoutes({ ...deps, serverUrl, ...kit }),
    }),
  });
}
