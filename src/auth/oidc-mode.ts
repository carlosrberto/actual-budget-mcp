// The `oidc` mode, as the configuration and the server see it.

import { ENV } from "../variables.js";
import type { AuthMode } from "./mode.js";
import { createOidcAuth } from "./oidc.js";
import {
  type OidcAuthConfig,
  type OidcSettings,
  oidcConfigFrom,
} from "./oidc-config.js";
import type { ProviderProblem } from "./provider-keys.js";
import {
  namingVariables,
  PROVIDER_ENV,
  PROVIDER_VARIABLES,
} from "./provider-variables.js";

export const OIDC_ENV = {
  ...PROVIDER_ENV,
  oidcAudience: "ACTUAL_OIDC_AUDIENCE",
  oidcScopes: "ACTUAL_OIDC_SCOPES",
} as const;

/** The variable of each setting; `people` are in the principals file. */
const VARIABLE_OF: Record<keyof OidcSettings | "people", string> = {
  issuer: OIDC_ENV.oidcIssuer,
  publicUrl: OIDC_ENV.oidcPublicUrl,
  audience: OIDC_ENV.oidcAudience,
  claim: OIDC_ENV.oidcClaim,
  scopes: OIDC_ENV.oidcScopes,
  people: ENV.principalsFile,
};

/** What to look at when the provider can't be read at start. */
const PROVIDER_HINT: Record<ProviderProblem, string> = {
  "provider-unreachable": `The OAuth provider didn't answer, so no one can be let in until it does. If it should be up, check ${OIDC_ENV.oidcIssuer}, and that this server can reach it.`,
  "provider-misconfigured": `What answers at ${OIDC_ENV.oidcIssuer} isn't that issuer's discovery document and keys, so no one can be let in. It must be exactly the document's \`issuer\`, to the last slash.`,
  "key-not-known-yet": "The provider's keys were read a moment ago.",
};

export const OIDC_MODE: AuthMode<OidcAuthConfig> = {
  name: "oidc",
  how: "by their signing in at your OAuth provider",
  page: "optional",
  variables: [
    PROVIDER_VARIABLES.issuer,
    PROVIDER_VARIABLES.publicUrl,
    {
      name: OIDC_ENV.oidcAudience,
      required: false,
      what: `With the \`oidc\` mode: what the provider puts in a token's \`aud\` for this server, and for nothing else; several are separated by commas. ${OIDC_ENV.oidcPublicUrl} by default.`,
    },
    PROVIDER_VARIABLES.claim,
    {
      name: OIDC_ENV.oidcScopes,
      required: false,
      what: "With the `oidc` mode: the scopes clients are told to ask the provider for, separated by spaces. `openid` by default; add those your claim or audience needs.",
    },
  ],
  configure: ({ env, map, peopleMayEnroll, mcpPath, hostAllowed, whatOf }) =>
    namingVariables(VARIABLE_OF, whatOf, () =>
      oidcConfigFrom(
        {
          issuer: env[OIDC_ENV.oidcIssuer],
          publicUrl: env[OIDC_ENV.oidcPublicUrl],
          audience: env[OIDC_ENV.oidcAudience],
          claim: env[OIDC_ENV.oidcClaim],
          scopes: env[OIDC_ENV.oidcScopes],
        },
        {
          principals: map.principals,
          peopleMayEnroll,
          mcpPath,
          hostAllowed,
        },
      ),
    ),
  create(config, deps) {
    const { checkProvider, ...auth } = createOidcAuth(config, deps);
    return {
      ...auth,
      async warnAtStart() {
        const code = await checkProvider();
        return code === null ? null : { code, message: PROVIDER_HINT[code] };
      },
    };
  },
};
