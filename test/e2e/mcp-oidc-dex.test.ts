// The oidc mode with Dex: the token is for the client that asked for it,
// and `sub` encodes the person's id with where they came from. So the
// audience is configured, and the person is known by either of two claims:
// the id as it is, inside another claim, or the encoded `sub` as it is.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OIDC_ENV } from "../../src/auth/oidc-mode.js";
import { createCleanup } from "../harness/cleanup.js";
import {
  CLIENT_ID,
  CONTAINER_HOOK_MS,
  idOf,
  type OidcProvider,
  startDex,
} from "../harness/oidc-providers.js";
import {
  askWith,
  freePort,
  itServesWhoSignsIn,
  lastCode,
  type OidcServer,
  startOidcServer,
} from "./oidc.js";
import { claimsOf, signIn } from "./sign-in.js";

let provider: OidcProvider;
let oidc: OidcServer;
const cleanup = createCleanup();

beforeAll(async () => {
  provider = await cleanup.add(startDex(await freePort()));
  oidc = await cleanup.add(
    startOidcServer(
      { "user-a": idOf("user-a"), "user-b": idOf("user-b") },
      async () => ({
        [OIDC_ENV.oidcIssuer]: provider.issuer,
        [OIDC_ENV.oidcAudience]: CLIENT_ID,
        [OIDC_ENV.oidcClaim]: "/federated_claims/user_id",
        [OIDC_ENV.oidcScopes]: "openid federated:id",
      }),
    ),
  );
}, CONTAINER_HOOK_MS);

afterAll(() => cleanup.stop(), CONTAINER_HOOK_MS);

describe("signed in at Dex", () => {
  itServesWhoSignsIn(() => ({ oidc, provider }));

  // For the same client, so for the same audience: decision 0016.
  it("the ID token of a sign-in is refused, by the one claim that tells", async () => {
    const { accessToken, idToken = "" } = await signIn(oidc.server.url, {
      clientId: CLIENT_ID,
      form: provider.form("user-a"),
    });
    const names = (token: string) => Object.keys(claimsOf(token));
    const only = names(idToken).filter(
      (name) => !names(accessToken).includes(name),
    );
    expect(only).toEqual(["c_hash"]);
    expect((await askWith(oidc, idToken)).status).toBe(401);
    expect(await lastCode(oidc.server)).toBe("id-token");
  });

  it("a person is known by an encoded sub too, compared as it is", async () => {
    const { accessToken } = await signIn(oidc.server.url, {
      clientId: CLIENT_ID,
      form: provider.form("user-a"),
    });
    const { sub } = claimsOf(accessToken) as { sub: string };
    expect(sub).not.toContain(idOf("user-a"));
    const bySub = await startOidcServer({ "user-a": sub }, async () => ({
      [OIDC_ENV.oidcIssuer]: provider.issuer,
      [OIDC_ENV.oidcAudience]: CLIENT_ID,
    }));
    try {
      expect((await askWith(bySub, accessToken)).status).toBe(200);
      const other = await signIn(bySub.server.url, {
        clientId: CLIENT_ID,
        form: provider.form("user-b"),
      });
      expect((await askWith(bySub, other.accessToken)).status).toBe(403);
      expect(await lastCode(bySub.server)).toBe("unknown-identity");
    } finally {
      await bySub.stop();
    }
  });
});
