// The auth modes for HTTP, in one place: a mode is a member of
// `AuthConfig` (what it is configured with, which config.ts reads) and
// a case of `createAuth`. Nothing else in the server names a mode.

import { createOidcAuth } from "./oidc.js";
import type { OidcAuthConfig } from "./oidc-config.js";
import { createTokenAuthenticator } from "./tokens.js";
import type { TokensAuthConfig } from "./tokens-config.js";
import { parseTokensFile } from "./tokens-file.js";
import type { HttpAuth } from "./types.js";

/** One member per mode, told apart by `mode`. */
export type AuthConfig = TokensAuthConfig | OidcAuthConfig;

export interface AuthDeps {
  /** A file's text as it is now. */
  readonly readFile: (path: string) => Promise<string>;
  /** For a mode that asks a provider something. */
  readonly fetch: typeof globalThis.fetch;
  readonly now: () => Date;
}

export function createAuth(config: AuthConfig, deps: AuthDeps): HttpAuth {
  switch (config.mode) {
    case "tokens":
      return {
        authenticator: createTokenAuthenticator(async () =>
          parseTokensFile(await deps.readFile(config.tokensFile)),
        ),
        publicDocuments: new Map(),
      };
    case "oidc":
      return createOidcAuth(config, deps);
  }
}
