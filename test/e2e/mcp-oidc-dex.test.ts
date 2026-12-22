// The oidc mode with Dex: the token is for the client that asked for it,
// and `sub` encodes the person's id with where they came from. So the
// audience is configured, and the person is known by either of two claims:
// the id as it is, inside another claim, or the encoded `sub` as it is.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import {
  CLIENT_ID,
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

beforeAll(async () => {
  provider = await startDex(await freePort());
  oidc = await startOidcServer(
    { "user-a": idOf("user-a"), "user-b": idOf("user-b") },
    async () => ({
      [ENV.oidcIssuer]: provider.issuer,
      [ENV.oidcAudience]: CLIENT_ID,
      [ENV.oidcClaim]: "/federated_claims/user_id",
      [ENV.oidcScopes]: "openid federated:id",
    }),
  );
});

afterAll(async () => {
  await oidc?.stop();
  await provider?.stop();
});

describe("signed in at Dex", () => {
  itServesWhoSignsIn(() => ({ oidc, provider }));

  it("a person is known by an encoded sub too, compared as it is", async () => {
    const { accessToken } = await signIn(oidc.server.url, {
      clientId: CLIENT_ID,
      form: provider.form("user-a"),
    });
    const { sub } = claimsOf(accessToken) as { sub: string };
    expect(sub).not.toContain(idOf("user-a"));
    const bySub = await startOidcServer({ "user-a": sub }, async () => ({
      [ENV.oidcIssuer]: provider.issuer,
      [ENV.oidcAudience]: CLIENT_ID,
    }));
    try {
      expect((await askWith(bySub, accessToken)).status).toBe(200);
      const other = await signIn(bySub.server.url, {
        clientId: CLIENT_ID,
        form: provider.form("user-b"),
      });
      expect((await askWith(bySub, other.accessToken)).status).toBe(403);
      expect(lastCode(bySub.server)).toBe("unknown-identity");
    } finally {
      await bySub.stop();
    }
  });
});
