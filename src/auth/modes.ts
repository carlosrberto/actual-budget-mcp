// The auth modes for HTTP: the one place where they are listed. A new
// mode is a module like `tokens-mode.ts` and an entry here; the settings,
// their table in docs/settings.md and what is refused with which follow.

import type { AuthDeps, AuthMode } from "./mode.js";
import { OAUTH_MODE } from "./oauth-mode.js";
import type { ProviderConfig } from "./oidc-config.js";
import { OIDC_MODE } from "./oidc-mode.js";
import { TOKENS_MODE } from "./tokens-mode.js";
import type { HttpAuth } from "./types.js";

/** The first is the default. */
const MODES = [TOKENS_MODE, OIDC_MODE, OAUTH_MODE] as const;

/** What one of them is configured with, told apart by `mode`. */
export type AuthConfig = ReturnType<(typeof MODES)[number]["configure"]>;

/** The same list, for whoever treats every mode alike. */
export const AUTH_MODES: readonly Omit<AuthMode<AuthConfig>, "create">[] =
  MODES;

/** The provider people sign in at, in a mode that has one. */
export const providerOf = (auth: AuthConfig): ProviderConfig | null =>
  "issuer" in auth && auth.issuer !== undefined ? auth : null;

export function createAuth(config: AuthConfig, deps: AuthDeps): HttpAuth {
  // Each mode's `create` takes its own configuration, which `mode` says
  // this is; that is more than TypeScript follows through a list.
  const mode = MODES.find(({ name }) => name === config.mode) as
    | AuthMode<AuthConfig>
    | undefined;
  if (mode === undefined) throw new Error("no such auth mode");
  return mode.create(config, deps);
}
