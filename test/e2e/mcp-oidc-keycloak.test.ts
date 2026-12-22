// The oidc mode with Keycloak: the token is for this server's address, and
// `sub` is the person's id there, which are the defaults.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OIDC_ENV } from "../../src/auth/oidc-mode.js";
import { createCleanup } from "../harness/cleanup.js";
import {
  CLIENT_ID,
  CONTAINER_HOOK_MS,
  idOf,
  type OidcProvider,
  startKeycloak,
} from "../harness/oidc-providers.js";
import {
  askWith,
  itServesWhoSignsIn,
  lastCode,
  type OidcServer,
  startOidcServer,
} from "./oidc.js";
import { signIn } from "./sign-in.js";

let provider: OidcProvider;
let oidc: OidcServer;
const cleanup = createCleanup();

beforeAll(async () => {
  oidc = await cleanup.add(
    startOidcServer(
      { "user-a": idOf("user-a"), "user-b": idOf("user-b") },
      async (publicUrl) => {
        provider = await cleanup.add(startKeycloak(publicUrl));
        return { [OIDC_ENV.oidcIssuer]: provider.issuer };
      },
    ),
  );
}, CONTAINER_HOOK_MS);

afterAll(() => cleanup.stop(), CONTAINER_HOOK_MS);

describe("signed in at Keycloak", () => {
  itServesWhoSignsIn(() => ({ oidc, provider }));

  it("an ID token is refused: it is for the client, not for this server", async () => {
    const { idToken = "" } = await signIn(oidc.server.url, {
      clientId: CLIENT_ID,
      form: provider.form("user-a"),
    });
    expect((await askWith(oidc, idToken)).status).toBe(401);
    expect(await lastCode(oidc.server)).toBe("wrong-audience");
  });
});
