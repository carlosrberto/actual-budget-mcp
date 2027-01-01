// The `oauth` mode, as the configuration and the server see it. It loads
// nothing of what makes the tokens, only what checks them.

import { isDocumentAddress } from "../connections/document.js";
import type { HolderDeps } from "../connections/holder.js";
import {
  type SigningKey,
  SigningKeyError,
  signingKeyFrom,
} from "../connections/signing-key.js";
import {
  DEFAULT_CONNECTION_DAYS,
  DEFAULT_TOKEN_MINUTES,
  type Lifetimes,
  lifetimesOf,
  MAX_CONNECTION_DAYS,
  MAX_TOKEN_MINUTES,
} from "../connections/terms.js";
import { ConfigError, ENV, type Env } from "../variables.js";
import { claimName } from "./claim.js";
import type { AuthMode } from "./mode.js";
import { createOauthAuth } from "./oauth.js";
import {
  type ProviderConfig,
  providerFrom,
  publicUrlFrom,
} from "./oidc-config.js";
import { createProviderKeys, type ProviderProblem } from "./provider-keys.js";
import {
  namingVariables,
  PROVIDER_ENV,
  PROVIDER_VARIABLES,
} from "./provider-variables.js";
import { secureUrl } from "./secure-url.js";

export const OAUTH_ENV = {
  signingKeyFile: "ACTUAL_OAUTH_SIGNING_KEY_FILE",
  apps: "ACTUAL_OAUTH_APPS",
  maxDays: "ACTUAL_OAUTH_MAX_DAYS",
  tokenMinutes: "ACTUAL_OAUTH_TOKEN_MINUTES",
  browserUrl: "ACTUAL_OAUTH_BROWSER_URL",
} as const;

interface OauthSettings {
  readonly mode: "oauth";
  /** This server's address as users give it to their AI app. */
  readonly publicUrl: string;
  readonly signingKey: SigningKey;
  /** Where that key was read: it may not be beside the database. */
  readonly signingKeyPath: string;
  /** The documents whose apps may connect; null for any. */
  readonly allowedApps: readonly string[] | null;
  readonly lifetimes: Lifetimes;
  /** An address of the browser's own; null when it is the public one. */
  readonly browserUrl: string | null;
}

/** With a provider's settings, or with none where users have passkeys alone. */
export type OauthAuthConfig =
  | (OauthSettings & ProviderConfig)
  | (OauthSettings & { readonly issuer?: never });

/** What doesn't work without the provider, unlike in the `oidc` mode. */
const NO_SIGN_IN =
  "Apps connected already go on, but no one can sign in to connect another";

const PROVIDER_HINT: Record<ProviderProblem, string> = {
  "provider-unreachable": `The OAuth provider didn't answer. ${NO_SIGN_IN} until it does. If it should be up, check ${PROVIDER_ENV.oidcIssuer}, and that this server can reach it.`,
  "provider-misconfigured": `What answers at ${PROVIDER_ENV.oidcIssuer} isn't that issuer's discovery document and keys. ${NO_SIGN_IN}. It must be exactly the document's \`issuer\`, to the last slash.`,
  "key-not-known-yet": "The provider's keys were read a moment ago.",
};

const wrong = (name: string, why: string) =>
  new ConfigError(`${name} is wrong. ${why}`);

export const OAUTH_MODE: AuthMode<OauthAuthConfig> = {
  name: "oauth",
  how: "by tokens this server gives an app once its user signs in, at your OAuth provider or with a passkey, and allows it",
  page: "required",
  variables: [
    PROVIDER_VARIABLES.issuer,
    PROVIDER_VARIABLES.publicUrl,
    PROVIDER_VARIABLES.claim,
    {
      name: OAUTH_ENV.signingKeyFile,
      required: true,
      what: "The path of the file with the key that signs the tokens this server gives, as `enrollment new-signing-key` prints one. Not in the database's folder.",
    },
    {
      name: OAUTH_ENV.apps,
      required: false,
      what: "With the `oauth` mode: the only AI apps that may be connected, besides those an admin adds: the addresses of their client ID documents, separated by commas. Any app by default. It doesn't disconnect those connected already.",
    },
    {
      name: OAUTH_ENV.maxDays,
      required: false,
      what: `With the \`oauth\` mode: how many days an app stays connected before its user has to allow it again, however much it is used: a whole number from 1 to ${MAX_CONNECTION_DAYS}, ${DEFAULT_CONNECTION_DAYS} by default. It counts for those connected already too.`,
    },
    {
      name: OAUTH_ENV.tokenMinutes,
      required: false,
      what: `With the \`oauth\` mode: how many minutes an access token works before the app renews it, which it does by itself: a whole number from 1 to ${MAX_TOKEN_MINUTES}, ${DEFAULT_TOKEN_MINUTES} by default. Disconnecting an app doesn't wait for it.`,
    },
    {
      name: OAUTH_ENV.browserUrl,
      required: false,
      what: "With the `oauth` mode: another address of this server, for the pages that only your users' browsers open, such as `https://budgets.example.com`, with no `/` at its end. It may be one that only your network reaches. The public address by default. Its host must be in `ACTUAL_HTTP_ALLOWED_HOSTS` too.",
    },
  ],
  configure({
    env,
    map,
    peopleMayEnroll,
    passkeysAlone,
    mcpPath,
    hostAllowed,
    readFileOf,
    whatOf,
  }) {
    const who = namingVariables(
      {
        issuer: PROVIDER_ENV.oidcIssuer,
        publicUrl: PROVIDER_ENV.publicUrl,
        claim: PROVIDER_ENV.oidcClaim,
        people: ENV.principalsFile,
      },
      whatOf,
      () =>
        passkeysAlone
          ? {
              publicUrl: publicUrlFrom(env[PROVIDER_ENV.publicUrl], {
                mcpPath,
                hostAllowed,
              }),
            }
          : {
              ...providerFrom(
                {
                  issuer: env[PROVIDER_ENV.oidcIssuer],
                  publicUrl: env[PROVIDER_ENV.publicUrl],
                  claim: env[PROVIDER_ENV.oidcClaim],
                },
                {
                  principals: map.principals,
                  peopleMayEnroll,
                  mcpPath,
                  hostAllowed,
                },
              ),
              // None of the provider's tokens is one here.
              audiences: [],
            },
    );
    const { path, text } = readFileOf(OAUTH_ENV.signingKeyFile);
    return {
      mode: "oauth",
      ...who,
      signingKey: keyFrom(text),
      signingKeyPath: path,
      allowedApps: appsFrom(env[OAUTH_ENV.apps]),
      lifetimes: lifetimesOf({
        tokenMinutes: wholeNumber(env, OAUTH_ENV.tokenMinutes, {
          max: MAX_TOKEN_MINUTES,
          byDefault: DEFAULT_TOKEN_MINUTES,
        }),
        connectionDays: wholeNumber(env, OAUTH_ENV.maxDays, {
          max: MAX_CONNECTION_DAYS,
          byDefault: DEFAULT_CONNECTION_DAYS,
        }),
      }),
      browserUrl: browserUrlFrom(env[OAUTH_ENV.browserUrl], hostAllowed),
    };
  },
  create(config, { connections, people, hasAccount, fetch, now }) {
    const { publicUrl, browserUrl, signingKey } = config;
    // The configuration refuses the mode without the page's database.
    if (connections === undefined) throw new Error("no connections to check");
    const authOver = (provider: HolderDeps["provider"]) =>
      createOauthAuth(publicUrl, browserUrl, {
        key: signingKey,
        connections,
        holders: { people, provider, hasAccount },
        now,
      });
    if (config.issuer === undefined) return authOver(null);
    const { issuer, claim } = config;
    return {
      ...authOver({ issuer, claim: claimName(claim) }),
      async warnAtStart() {
        const code = await createProviderKeys(issuer, { fetch, now }).check();
        return code === null ? null : { code, message: PROVIDER_HINT[code] };
      },
    };
  },
};

function keyFrom(text: string): SigningKey {
  try {
    return signingKeyFrom(text);
  } catch (thrown) {
    if (!(thrown instanceof SigningKeyError)) throw thrown;
    throw wrong(OAUTH_ENV.signingKeyFile, thrown.message);
  }
}

function appsFrom(value: string | undefined): readonly string[] | null {
  if (value === undefined) return null;
  const apps = value.split(",").map((app) => app.trim());
  if (!apps.every(isDocumentAddress)) {
    throw wrong(
      OAUTH_ENV.apps,
      "It must be addresses separated by commas, each of an app's client ID document, with https:// and a path; unset it for any app.",
    );
  }
  return apps;
}

/** As it goes before a path: no `/` at its end, and nothing after one. */
function browserUrlFrom(
  value: string | undefined,
  hostAllowed: (hostname: string) => boolean,
): string | null {
  if (value === undefined) return null;
  const text = value.trim();
  const url = secureUrl(text);
  const asItIs = url?.pathname === "/" ? `${text}/` : text;
  if (
    url === null ||
    text.endsWith("/") ||
    text.includes("?") ||
    url.href !== asItIs
  ) {
    throw wrong(
      OAUTH_ENV.browserUrl,
      "It must be an address with https:// (http:// only for this machine), the name in lowercase, no query, and no / at its end.",
    );
  }
  if (!hostAllowed(url.hostname)) {
    throw wrong(
      OAUTH_ENV.browserUrl,
      `Its host isn't in ${ENV.httpAllowedHosts}, so every request would be refused; add it there.`,
    );
  }
  return text;
}

function wholeNumber(
  env: Env,
  name: string,
  { max, byDefault }: { readonly max: number; readonly byDefault: number },
): number {
  const value = env[name]?.trim();
  if (value === undefined) return byDefault;
  const number = /^\d{1,4}$/.test(value) ? Number(value) : Number.NaN;
  if (!(number >= 1 && number <= max)) {
    throw wrong(
      name,
      `It must be a whole number from 1 to ${max}; unset it for ${byDefault}.`,
    );
  }
  return number;
}
