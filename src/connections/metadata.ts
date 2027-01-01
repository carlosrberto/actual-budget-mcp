// What this server says of itself as a maker of tokens (RFC 8414): an app
// finds it from the protected resource's own document, and connects by what
// it says alone.
//
// It is ours, and not the library's (oidc-provider 9.16.4,
// lib/actions/discovery.js), which always lists `openid`: this server is no
// provider of identities, and an app that asked for one would be refused.
// Claude identifies itself by its document only when both
// `client_id_metadata_document_supported` and `none` are here; ChatGPT uses
// its one address for every server only when `iss` is in the answers. A list
// without `offline_access` has apps that don't ask to be renewed.

import type { Addresses } from "./addresses.js";
import { RENEWAL_SCOPE, SCOPE } from "./terms.js";

/** How an app may prove that it is itself; `none` for one with no secret. */
export const CLIENT_AUTH_METHODS = [
  "none",
  "client_secret_basic",
  "client_secret_post",
] as const;

export const serverMetadata = (
  addresses: Addresses,
): Readonly<Record<string, unknown>> => ({
  issuer: addresses.issuer,
  authorization_endpoint: addresses.authorize,
  token_endpoint: addresses.token,
  revocation_endpoint: addresses.revoke,
  scopes_supported: [SCOPE, RENEWAL_SCOPE],
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: CLIENT_AUTH_METHODS,
  revocation_endpoint_auth_methods_supported: CLIENT_AUTH_METHODS,
  authorization_response_iss_parameter_supported: true,
  client_id_metadata_document_supported: true,
});
