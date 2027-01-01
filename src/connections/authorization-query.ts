// What an app asks for, as the library is given it. This server has one scope
// and always asks the person, so those two are written here and not taken
// from the app. Plain text in, plain text out.
//
// Read in oidc-provider 9.16.4 (lib/actions/authorization/scopes.js and
// interactions.js): a request with no scope of ours is refused; without
// `prompt=consent`, `offline_access` is dropped; and a parameter that only
// OpenID Connect has, such as `nonce`, is refused without `openid`, which
// this server hasn't.

import { RENEWAL_SCOPE, SCOPE } from "./terms.js";

/**
 * What goes on as the app sent it, twice if it was sent twice, which the
 * library refuses. `request` and `request_uri` have another request in them:
 * they go on to be refused, not passed over.
 */
const PASSED_ON: ReadonlySet<string> = new Set([
  "client_id",
  "code_challenge",
  "code_challenge_method",
  "redirect_uri",
  "request",
  "request_uri",
  "resource",
  "response_mode",
  "response_type",
  "state",
]);

export function authorizationQuery(query: string): string {
  const asked = new URLSearchParams(query);
  const given = new URLSearchParams(
    [...asked].filter(([name]) => PASSED_ON.has(name)),
  );
  given.set("scope", `${SCOPE} ${RENEWAL_SCOPE}`);
  // `none` asks for an answer with no page at all: the library refuses it,
  // as there always is one.
  given.set("prompt", asked.get("prompt") === "none" ? "none" : "consent");
  return given.toString();
}
