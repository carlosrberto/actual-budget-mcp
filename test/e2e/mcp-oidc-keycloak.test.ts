// The oidc mode with Keycloak: the token is for this server's address, and
// `sub` is the person's id there, which are the defaults.

import { afterAll, beforeAll, describe } from "vitest";
import { ENV } from "../../src/config.js";
import {
  idOf,
  type OidcProvider,
  startKeycloak,
} from "../harness/oidc-providers.js";
import {
  itServesWhoSignsIn,
  type OidcServer,
  startOidcServer,
} from "./oidc.js";

let provider: OidcProvider;
let oidc: OidcServer;

beforeAll(async () => {
  oidc = await startOidcServer(
    { "user-a": idOf("user-a"), "user-b": idOf("user-b") },
    async (publicUrl) => {
      provider = await startKeycloak(publicUrl);
      return { [ENV.oidcIssuer]: provider.issuer };
    },
  );
});

afterAll(async () => {
  await oidc?.stop();
  await provider?.stop();
});

describe("signed in at Keycloak", () => {
  itServesWhoSignsIn(() => ({ oidc, provider }));
});
