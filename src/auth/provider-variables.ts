// The settings of the provider people sign in at, for each mode that has one,
// and what is wrong with them said by the variable's name.

import { ConfigError, ENV } from "../variables.js";
import type { ModeContext, ModeVariable } from "./mode.js";
import { OidcConfigError, type OidcSettings } from "./oidc-config.js";

export const PROVIDER_ENV = {
  oidcIssuer: "ACTUAL_OIDC_ISSUER",
  publicUrl: "ACTUAL_PUBLIC_URL",
  oidcClaim: "ACTUAL_OIDC_CLAIM",
} as const;

/** The same objects in each mode, so that the settings' list has each once. */
export const PROVIDER_VARIABLES = {
  issuer: {
    name: PROVIDER_ENV.oidcIssuer,
    required: true,
    what: "The OAuth provider users sign in at: its issuer, exactly as its discovery document has it, with https://. Not with passkeys alone.",
  },
  publicUrl: {
    name: PROVIDER_ENV.publicUrl,
    required: true,
    what: `This server's address as users give it to their AI app, such as https://mcp.example.com/mcp. Its name must be in ${ENV.httpAllowedHosts} too.`,
  },
  claim: {
    name: PROVIDER_ENV.oidcClaim,
    required: false,
    what: "With the `oidc` and `oauth` modes: the provider's claim that says who someone is, compared with each user's `oidcIdentity` in the principals file. `sub` by default; a JSON Pointer, such as /federated_claims/user_id, for one inside another.",
  },
} as const satisfies Record<string, ModeVariable>;

/** What `read` gives; a setting it refuses is named by its variable. */
export function namingVariables<T>(
  variableOf: Readonly<Partial<Record<keyof OidcSettings | "people", string>>>,
  whatOf: ModeContext["whatOf"],
  read: () => T,
): T {
  try {
    return read();
  } catch (thrown) {
    if (!(thrown instanceof OidcConfigError)) throw thrown;
    const name = variableOf[thrown.setting] ?? thrown.setting;
    throw new ConfigError(`${name} ${thrown.message} ${whatOf(name)}`);
  }
}
